insert into public.services (
  name, slug, description, price_paise, duration_minutes, active, display_order, category, price_approved
)
select
  proposed.name,
  proposed.slug,
  proposed.description,
  proposed.price_paise,
  proposed.duration_minutes,
  true,
  proposed.display_order,
  proposed.category,
  true
from (values
  ('Haircut & Styling', 'haircut-styling', 'Cut and styling finish', 14900, 30, 5, 'Haircuts'),
  ('Beard Trim & Shape', 'beard-trim-shape', 'Trim and shape', 9900, 20, 6, 'Beard styling'),
  ('Hair Wash', 'hair-wash', 'Hair wash', 9900, 15, 7, 'Hair treatments'),
  ('Hair Colouring', 'hair-colouring', 'Hair colouring service', 39900, 60, 8, 'Hair colouring'),
  ('Hair Spa', 'hair-spa', 'Hair spa treatment', 49900, 45, 9, 'Hair spa'),
  ('Facial', 'facial', 'Facial treatment', 39900, 45, 10, 'Facials'),
  ('Head Massage', 'head-massage', 'Head massage', 14900, 20, 11, 'Head massage'),
  ('Hair Straightening', 'hair-straightening', 'Hair straightening service', 149900, 90, 12, 'Hair treatments'),
  ('Dandruff Care', 'dandruff-care', 'Dandruff care treatment', 29900, 30, 13, 'Hair treatments'),
  ('Grooming Package', 'grooming-package', 'Introductory grooming package', 49900, 60, 14, 'Grooming packages')
) as proposed(name, slug, description, price_paise, duration_minutes, display_order, category)
where not exists (
  select 1
  from public.services existing
  where lower(existing.name) = lower(proposed.name)
     or lower(existing.slug) = lower(proposed.slug)
)
on conflict do nothing;

create table if not exists public.custom_service_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  service_name text not null check (length(trim(service_name)) between 2 and 120),
  requirements text not null check (length(trim(requirements)) between 10 and 2000),
  contact_name text not null check (length(trim(contact_name)) between 2 and 120),
  contact_phone text check (contact_phone is null or contact_phone ~ '^[6-9][0-9]{9}$'),
  contact_email text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  approved_price_paise integer check (approved_price_paise is null or approved_price_paise > 0),
  approved_duration_minutes integer check (approved_duration_minutes is null or approved_duration_minutes between 5 and 240),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint custom_service_request_approval_details check (
    (status = 'approved' and approved_price_paise is not null and approved_duration_minutes is not null
      and reviewed_by is not null and reviewed_at is not null)
    or (status <> 'approved' and approved_price_paise is null and approved_duration_minutes is null
      and ((status = 'pending' and reviewed_by is null and reviewed_at is null)
        or (status = 'rejected' and reviewed_by is not null and reviewed_at is not null)))
  )
);

create index if not exists custom_service_requests_customer_created_idx
  on public.custom_service_requests (customer_id, created_at desc);
create index if not exists custom_service_requests_status_created_idx
  on public.custom_service_requests (status, created_at desc);

alter table public.custom_service_requests enable row level security;

create or replace function public.is_verified_customer()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and p.role = 'customer'
      and p.active
  )
$$;

revoke all on function public.is_verified_customer() from public, anon;
grant execute on function public.is_verified_customer() to authenticated;

drop policy if exists "Customers submit own custom service requests" on public.custom_service_requests;
create policy "Customers submit own custom service requests"
  on public.custom_service_requests for insert
  with check (
    customer_id = (select auth.uid())
    and public.is_verified_customer()
    and lower(contact_email) = lower((select auth.jwt() ->> 'email'))
  );

drop policy if exists "Customers and managers read custom service requests" on public.custom_service_requests;
create policy "Customers and managers read custom service requests"
  on public.custom_service_requests for select
  using (
    customer_id = (select auth.uid())
    or public.current_app_role() = 'owner'
  );

drop policy if exists "Managers review custom service requests" on public.custom_service_requests;
create policy "Managers review custom service requests"
  on public.custom_service_requests for update
  using (status = 'pending' and public.current_app_role() = 'owner')
  with check (status in ('approved', 'rejected') and public.current_app_role() = 'owner');

revoke all on public.custom_service_requests from public, anon, authenticated;
grant select on public.custom_service_requests to authenticated;
grant insert (customer_id, service_name, requirements, contact_name, contact_phone, contact_email)
  on public.custom_service_requests to authenticated;
grant update (status, approved_price_paise, approved_duration_minutes, reviewed_by, reviewed_at)
  on public.custom_service_requests to authenticated;
