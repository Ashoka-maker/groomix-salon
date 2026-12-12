alter table public.services
  add column if not exists category text not null default 'Other',
  add column if not exists price_approved boolean not null default false;

create index if not exists services_public_menu_idx
  on public.services (display_order, name)
  where active and price_approved;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'services_category_length'
      and conrelid = 'public.services'::regclass
  ) then
    alter table public.services
      add constraint services_category_length check (length(trim(category)) between 2 and 50);
  end if;
end;
$$;

alter table public.feedback
  add column if not exists staff_comments text check (staff_comments is null or length(staff_comments) <= 1000),
  add column if not exists hygiene_comments text check (hygiene_comments is null or length(hygiene_comments) <= 1000);

update public.services set price_approved = false;

insert into public.services
  (name, slug, description, price_paise, duration_minutes, active, display_order, category, price_approved)
values
  ('Classic haircut', 'classic-haircut', 'Price pending owner approval', 0, 30, false, 20, 'Haircuts', false),
  ('Beard styling', 'beard-styling', 'Price pending owner approval', 0, 25, false, 30, 'Beard styling', false),
  ('Traditional shave', 'traditional-shave', 'Price pending owner approval', 0, 25, false, 40, 'Shaving', false),
  ('Facial', 'groomix-facial', 'Price pending owner approval', 0, 45, false, 50, 'Facials', false),
  ('Skincare consultation', 'skincare-consultation', 'Price pending owner approval', 0, 30, false, 60, 'Skincare', false),
  ('Hair spa', 'groomix-hair-spa', 'Price pending owner approval', 0, 45, false, 70, 'Hair spa', false),
  ('Head massage', 'groomix-head-massage', 'Price pending owner approval', 0, 20, false, 80, 'Head massage', false),
  ('Hair colouring', 'groomix-hair-colouring', 'Price pending owner approval', 0, 60, false, 90, 'Hair colouring', false),
  ('Hair treatment', 'groomix-hair-treatment', 'Price pending owner approval', 0, 45, false, 100, 'Hair treatments', false),
  ('Grooming package', 'groomix-grooming-package', 'Price pending owner approval', 0, 60, false, 110, 'Grooming packages', false)
on conflict do nothing;

create or replace function public.enforce_salon_operating_hours()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_start timestamp without time zone;
  v_end timestamp without time zone;
begin
  v_start := new.starts_at at time zone 'Asia/Kolkata';
  v_end := new.ends_at at time zone 'Asia/Kolkata';

  if extract(isodow from v_start) = 2 then
    raise exception 'The salon is closed on Tuesdays' using errcode = '22023';
  end if;
  if v_start::date <> v_end::date
    or v_start::time < time '06:00'
    or v_start::time >= time '21:00'
    or v_end::time > time '21:00' then
    raise exception 'Appointments must start after 6:00 AM and finish by 9:00 PM India time' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_operating_hours_guard on public.appointments;
create trigger appointments_operating_hours_guard
  before insert or update of starts_at, ends_at on public.appointments
  for each row execute function public.enforce_salon_operating_hours();

create or replace function public.enforce_approved_service_price()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.services
    where id = new.service_id
      and active
      and price_approved
      and price_paise = new.unit_price_paise
      and duration_minutes = new.duration_minutes
  ) then
    raise exception 'This service is inactive or its price and duration do not have owner approval' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists appointment_items_approved_service_guard on public.appointment_items;
create trigger appointment_items_approved_service_guard
  before insert or update of service_id, unit_price_paise, duration_minutes on public.appointment_items
  for each row execute function public.enforce_approved_service_price();

revoke all on function public.enforce_approved_service_price() from public, anon, authenticated;

create or replace function public.get_public_feedback()
returns table (
  rating smallint,
  comments text,
  customer_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select f.rating,
         f.comments,
         split_part(c.full_name, ' ', 1) as customer_name,
         f.created_at
  from public.feedback f
  join public.customers c on c.id = f.customer_id
  join public.appointments a on a.id = f.appointment_id and a.customer_id = f.customer_id
  where f.private = false
    and a.status = 'completed'
    and f.comments is not null
    and length(trim(f.comments)) > 0
  order by f.created_at desc
  limit 20
$$;

revoke all on function public.get_public_feedback() from public;
grant execute on function public.get_public_feedback() to anon, authenticated;

create or replace function public.get_public_feedback_summary()
returns table (average_rating numeric, review_count bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select round(avg(f.rating)::numeric, 2), count(*)
  from public.feedback f
  join public.appointments a on a.id = f.appointment_id and a.customer_id = f.customer_id
  where f.private = false and a.status = 'completed'
$$;

revoke all on function public.get_public_feedback_summary() from public;
grant execute on function public.get_public_feedback_summary() to anon, authenticated;

create or replace function public.cancel_my_appointment(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.appointment_status;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to cancel this appointment' using errcode = '42501';
  end if;

  select a.status into v_status
  from public.appointments a
  join public.customers c on c.id = a.customer_id
  where a.id = p_appointment_id
    and c.profile_id = (select auth.uid())
    and a.starts_at > now()
  for update of a;

  if not found then
    raise exception 'Appointment not found or no longer eligible for cancellation' using errcode = 'P0002';
  end if;
  if v_status not in ('requested', 'confirmed') then
    raise exception 'Only requested or confirmed future appointments can be cancelled online' using errcode = '22023';
  end if;

  update public.appointments set status = 'cancelled' where id = p_appointment_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values ((select auth.uid()), 'appointment.customer_cancelled', 'appointment', p_appointment_id,
      jsonb_build_object('from', v_status, 'to', 'cancelled'));
end;
$$;

revoke all on function public.cancel_my_appointment(uuid) from public;
grant execute on function public.cancel_my_appointment(uuid) to authenticated;
