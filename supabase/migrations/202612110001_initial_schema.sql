create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create type public.app_role as enum ('owner', 'admin', 'barber', 'receptionist', 'customer');
create type public.appointment_status as enum ('requested', 'confirmed', 'checked_in', 'in_service', 'completed', 'cancelled', 'rejected', 'no_show');
create type public.payment_status as enum ('pending', 'paid', 'failed', 'refunded', 'partially_refunded');
create type public.coupon_reward_type as enum ('fixed', 'percentage', 'free_service');
create type public.referral_status as enum ('pending', 'qualified', 'rewarded', 'expired', 'rejected');

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_name text;
  v_phone text;
begin
  v_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'New customer');
  v_phone := nullif(regexp_replace(coalesce(new.phone, ''), '^\+91', ''), '');
  if v_phone !~ '^[6-9][0-9]{9}$' then v_phone := null; end if;

  insert into public.profiles (id, full_name, phone, role)
    values (new.id, v_name, v_phone, 'customer')
    on conflict (id) do nothing;
  if v_phone is not null then
    insert into public.customers (profile_id, full_name, phone)
      values (new.id, v_name, v_phone)
      on conflict (phone) do update set profile_id = excluded.profile_id, updated_at = now();
  end if;
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text unique check (phone is null or phone ~ '^[6-9][0-9]{9}$'),
  role public.app_role not null default 'customer',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text not null unique check (phone ~ '^[6-9][0-9]{9}$'),
  email text,
  marketing_consent boolean not null default false,
  whatsapp_consent boolean not null default false,
  consent_updated_at timestamptz,
  preferred_barber_id uuid,
  haircut_preferences text,
  beard_preferences text,
  birthday date,
  referral_code text not null unique default upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 10)),
  loyalty_balance integer not null default 0 check (loyalty_balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  full_name text not null,
  phone text check (phone is null or phone ~ '^[6-9][0-9]{9}$'),
  role text not null check (role in ('barber', 'receptionist', 'manager')),
  active boolean not null default true,
  joined_at date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.customers add constraint customers_preferred_barber_fk
  foreign key (preferred_barber_id) references public.staff(id) on delete set null;

create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text not null default '',
  price_paise integer not null check (price_paise >= 0),
  duration_minutes integer not null check (duration_minutes between 5 and 240),
  active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  barber_id uuid references public.staff(id) on delete set null,
  status public.appointment_status not null default 'requested',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  notes text,
  source text not null default 'website' check (source in ('website', 'phone', 'walk_in', 'admin')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  constraint appointments_no_barber_overlap
    exclude using gist (
      barber_id with =,
      tstzrange(starts_at, ends_at, '[)') with &&
    )
    where (barber_id is not null and status not in ('cancelled', 'rejected'))
);

create table public.appointment_items (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete restrict,
  service_name text not null,
  unit_price_paise integer not null check (unit_price_paise >= 0),
  duration_minutes integer not null check (duration_minutes > 0),
  created_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid unique references public.appointments(id) on delete set null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  invoice_number bigint generated always as identity unique,
  subtotal_paise integer not null check (subtotal_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  tax_paise integer not null default 0 check (tax_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  status public.payment_status not null default 'pending',
  issued_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  provider text not null check (provider in ('cash', 'upi', 'card', 'razorpay')),
  provider_reference text unique,
  amount_paise integer not null check (amount_paise > 0),
  status public.payment_status not null default 'pending',
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  service_quality smallint check (service_quality between 1 and 5),
  barber_behaviour smallint check (barber_behaviour between 1 and 5),
  cleanliness smallint check (cleanliness between 1 and 5),
  waiting_time smallint check (waiting_time between 1 and 5),
  comments text check (comments is null or length(comments) <= 2000),
  private boolean not null default true,
  flagged_for_review boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete set null,
  feedback_id uuid references public.feedback(id) on delete set null,
  description text not null check (length(trim(description)) between 5 and 4000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  resolution text,
  follow_up_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,32}$'),
  description text not null default '',
  reward_type public.coupon_reward_type not null,
  reward_value integer not null check (reward_value > 0),
  minimum_bill_paise integer not null default 0 check (minimum_bill_paise >= 0),
  max_discount_paise integer check (max_discount_paise is null or max_discount_paise >= 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  per_customer_limit integer not null default 1 check (per_customer_limit > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (expires_at is null or expires_at > starts_at)
);

create table public.coupon_services (
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  primary key (coupon_id, service_id)
);

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  invoice_id uuid not null unique references public.invoices(id) on delete restrict,
  discount_paise integer not null check (discount_paise >= 0),
  redeemed_at timestamptz not null default now(),
  unique (coupon_id, customer_id, invoice_id)
);

create table public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  points integer not null check (points <> 0),
  reason text not null check (length(trim(reason)) between 2 and 240),
  idempotency_key text unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_customer_id uuid not null references public.customers(id) on delete restrict,
  referred_customer_id uuid unique references public.customers(id) on delete restrict,
  referral_code text not null references public.customers(referral_code) on delete restrict,
  status public.referral_status not null default 'pending',
  qualifying_invoice_id uuid unique references public.invoices(id) on delete set null,
  reward_points integer not null default 0 check (reward_points >= 0),
  qualified_at timestamptz,
  rewarded_at timestamptz,
  created_at timestamptz not null default now(),
  check (referrer_customer_id is distinct from referred_customer_id)
);

create table public.message_consents (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  purpose text not null check (purpose in ('transactional', 'marketing')),
  consented boolean not null,
  source text not null,
  recorded_at timestamptz not null default now(),
  unique (customer_id, channel, purpose)
);

create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  template_name text not null,
  purpose text not null check (purpose in ('transactional', 'marketing')),
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed', 'skipped', 'opted_out')),
  provider_reference text,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz,
  error_code text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.message_schedules (
  id uuid primary key default gen_random_uuid(),
  event text not null unique check (event in ('after_service', 'satisfaction_check', 'grooming_reminder', 'rebooking_reminder', 'comeback')),
  delay_hours integer not null check (delay_hours >= 0),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null check (length(trim(description)) between 2 and 240),
  category text not null,
  amount_paise integer not null check (amount_paise > 0),
  spent_on date not null default current_date,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.staff_attendance (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  work_date date not null default current_date,
  clock_in timestamptz,
  clock_out timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  unique (staff_id, work_date),
  check (clock_out is null or clock_in is not null and clock_out > clock_in)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index appointments_starts_at_idx on public.appointments(starts_at);
create index appointments_customer_starts_idx on public.appointments(customer_id, starts_at desc);
create index appointments_barber_starts_idx on public.appointments(barber_id, starts_at) where barber_id is not null;
create index appointment_items_appointment_idx on public.appointment_items(appointment_id);
create index invoices_customer_issued_idx on public.invoices(customer_id, issued_at desc);
create index feedback_rating_created_idx on public.feedback(rating, created_at desc);
create index customers_created_idx on public.customers(created_at desc);
create index notification_queue_idx on public.notification_logs(status, next_attempt_at) where status in ('queued', 'failed');
create index expenses_spent_on_idx on public.expenses(spent_on desc);
create index audit_logs_entity_idx on public.audit_logs(entity_type, entity_id, created_at desc);

create or replace function public.current_app_role()
returns public.app_role language sql stable security definer
set search_path = public, pg_temp as $$
  select role from public.profiles where id = (select auth.uid()) and active = true
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce(public.current_app_role() in ('owner', 'admin', 'barber', 'receptionist'), false)
$$;

create or replace function public.can_manage_customers()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce(public.current_app_role() in ('owner', 'admin', 'receptionist'), false)
$$;

create or replace function public.can_view_customer(p_customer_id uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select public.can_manage_customers() or (
    public.current_app_role() = 'barber'
    and exists (
      select 1 from public.appointments a
      join public.staff s on s.id = a.barber_id
      where a.customer_id = p_customer_id and s.profile_id = (select auth.uid())
    )
  )
$$;

create or replace function public.can_view_appointment(p_appointment_id uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select public.can_manage_customers() or exists (
    select 1 from public.appointments a
    join public.staff s on s.id = a.barber_id
    where a.id = p_appointment_id and s.profile_id = (select auth.uid())
      and public.current_app_role() = 'barber'
  )
$$;

alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.staff enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.appointment_items enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.feedback enable row level security;
alter table public.complaints enable row level security;
alter table public.coupons enable row level security;
alter table public.coupon_services enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.referrals enable row level security;
alter table public.message_consents enable row level security;
alter table public.notification_logs enable row level security;
alter table public.message_schedules enable row level security;
alter table public.expenses enable row level security;
alter table public.staff_attendance enable row level security;
alter table public.audit_logs enable row level security;

create policy "Profiles are visible to self or staff" on public.profiles for select
  using (id = (select auth.uid()) or public.can_manage_customers());
create policy "Staff manage profiles" on public.profiles for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Customers see own customer record" on public.customers for select
  using (profile_id = (select auth.uid()) or public.can_view_customer(id));
create policy "Staff manage customers" on public.customers for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Staff read staff" on public.staff for select
  using (profile_id = (select auth.uid()) or public.can_manage_customers());
create policy "Managers manage staff" on public.staff for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Public can read active services" on public.services for select using (active or public.is_staff());
create policy "Managers manage services" on public.services for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Customers see own appointments" on public.appointments for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())) or public.can_view_appointment(id));
create policy "Staff manage appointments" on public.appointments for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Appointment item access" on public.appointment_items for select
  using (appointment_id in (select id from public.appointments));
create policy "Staff manage appointment items" on public.appointment_items for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Invoice owner or staff access" on public.invoices for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())) or public.can_manage_customers());
create policy "Staff manage invoices" on public.invoices for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Payment owner or staff access" on public.payments for select
  using (invoice_id in (select id from public.invoices where customer_id in (select id from public.customers where profile_id = (select auth.uid()))) or public.can_manage_customers());
create policy "Staff manage payments" on public.payments for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Feedback owner or staff access" on public.feedback for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())) or public.can_manage_customers());
create policy "Customers submit own feedback" on public.feedback for insert
  with check (
    customer_id in (select id from public.customers where profile_id = (select auth.uid()))
    and appointment_id in (
      select id from public.appointments
      where customer_id in (select id from public.customers where profile_id = (select auth.uid()))
        and status = 'completed'
    )
  );
create policy "Staff manage feedback" on public.feedback for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Staff manage complaints" on public.complaints for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Customers see own complaints" on public.complaints for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())));
create policy "Customers read available coupons" on public.coupons for select
  using (active and starts_at <= now() and (expires_at is null or expires_at > now()) or public.can_manage_customers());
create policy "Managers manage coupons" on public.coupons for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Coupon services are readable" on public.coupon_services for select using (true);
create policy "Managers manage coupon services" on public.coupon_services for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Customers see own coupon redemptions" on public.coupon_redemptions for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())) or public.can_manage_customers());
create policy "Staff manage coupon redemptions" on public.coupon_redemptions for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Customers see own loyalty transactions" on public.loyalty_transactions for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())) or public.can_manage_customers());
create policy "Staff manage loyalty transactions" on public.loyalty_transactions for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Referral participants or staff see referral" on public.referrals for select
  using (
    referrer_customer_id in (select id from public.customers where profile_id = (select auth.uid()))
    or referred_customer_id in (select id from public.customers where profile_id = (select auth.uid()))
    or public.can_manage_customers()
  );
create policy "Staff manage referrals" on public.referrals for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Customers manage own message consent" on public.message_consents for all
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())))
  with check (customer_id in (select id from public.customers where profile_id = (select auth.uid())));
create policy "Staff manage consents" on public.message_consents for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Customers see own notification status" on public.notification_logs for select
  using (customer_id in (select id from public.customers where profile_id = (select auth.uid())) or public.can_manage_customers());
create policy "Staff manage notification logs" on public.notification_logs for all
  using (public.can_manage_customers()) with check (public.can_manage_customers());
create policy "Staff read message schedules" on public.message_schedules for select using (public.is_staff());
create policy "Managers manage message schedules" on public.message_schedules for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Managers manage expenses" on public.expenses for all
  using (public.current_app_role() in ('owner', 'admin')) with check (public.current_app_role() in ('owner', 'admin'));
create policy "Staff manage attendance" on public.staff_attendance for all
  using (public.can_manage_customers() or staff_id in (select id from public.staff where profile_id = (select auth.uid())))
  with check (public.can_manage_customers() or staff_id in (select id from public.staff where profile_id = (select auth.uid())));
create policy "Owners read audit logs" on public.audit_logs for select
  using (public.current_app_role() in ('owner', 'admin'));
create policy "Owners insert audit logs" on public.audit_logs for insert
  with check (public.current_app_role() in ('owner', 'admin') and actor_id = (select auth.uid()));

create or replace function public.update_my_grooming_preferences(
  p_haircut_preferences text,
  p_beard_preferences text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if length(coalesce(p_haircut_preferences, '')) > 1000 or length(coalesce(p_beard_preferences, '')) > 1000 then
    raise exception 'Preference notes must be 1000 characters or fewer' using errcode = '22023';
  end if;
  update public.customers
    set haircut_preferences = nullif(trim(p_haircut_preferences), ''),
        beard_preferences = nullif(trim(p_beard_preferences), ''),
        updated_at = now()
    where profile_id = (select auth.uid());
  if not found then raise exception 'Customer profile not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.update_my_grooming_preferences(text, text) from public;
grant execute on function public.update_my_grooming_preferences(text, text) to authenticated;

create or replace function public.update_my_display_name(p_full_name text)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if length(trim(p_full_name)) not between 2 and 120 then
    raise exception 'Please enter a name between 2 and 120 characters' using errcode = '22023';
  end if;
  update public.profiles set full_name = trim(p_full_name), updated_at = now()
    where id = (select auth.uid()) and role = 'customer';
  if not found then raise exception 'Customer profile not found' using errcode = 'P0002'; end if;
  update public.customers set full_name = trim(p_full_name), updated_at = now()
    where profile_id = (select auth.uid());
end;
$$;
revoke all on function public.update_my_display_name(text) from public;
grant execute on function public.update_my_display_name(text) to authenticated;

create or replace function public.request_appointment(
  p_full_name text,
  p_phone text,
  p_service_slug text,
  p_starts_at timestamptz,
  p_contact_consent boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid;
  v_service public.services%rowtype;
  v_staff_id uuid;
  v_appointment_id uuid;
  v_ends_at timestamptz;
begin
  if p_contact_consent is not true then
    raise exception 'Consent is required for an appointment confirmation message' using errcode = '22023';
  end if;
  if length(trim(p_full_name)) < 2 or p_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Please enter a valid name and Indian mobile number' using errcode = '22023';
  end if;
  if p_starts_at <= now() or p_starts_at > now() + interval '90 days' then
    raise exception 'Choose an appointment time within the next 90 days' using errcode = '22023';
  end if;
  if extract(isodow from p_starts_at at time zone 'Asia/Kolkata') = 1
    or (p_starts_at at time zone 'Asia/Kolkata')::time < time '10:00'
    or (p_starts_at at time zone 'Asia/Kolkata')::time >= time '21:00' then
    raise exception 'The salon is closed at that time' using errcode = '22023';
  end if;
  select * into v_service from public.services where slug = p_service_slug and active = true;
  if not found then raise exception 'This service is not currently available' using errcode = '22023'; end if;
  v_ends_at := p_starts_at + make_interval(mins => v_service.duration_minutes);

  perform pg_advisory_xact_lock(hashtext('fellow-form-salon-booking'));
  insert into public.customers (full_name, phone)
    values (trim(p_full_name), p_phone)
    on conflict (phone) do update set updated_at = now()
    returning id into v_customer_id;

  if exists (
    select 1 from public.appointments a
    where a.customer_id = v_customer_id
      and a.status not in ('cancelled', 'rejected')
      and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'You already have an appointment around that time' using errcode = '23P01';
  end if;
  if (
    select count(*) from public.appointments a
    where a.customer_id = v_customer_id
      and a.created_at >= now() - interval '24 hours'
      and a.status not in ('cancelled', 'rejected')
  ) >= 3 then
    raise exception 'Please call the salon to make another request today' using errcode = '22023';
  end if;

  select s.id into v_staff_id from public.staff s
    where s.active and s.role = 'barber'
      and not exists (
        select 1 from public.appointments a
        where a.barber_id = s.id
          and a.status not in ('cancelled', 'rejected')
          and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)')
      )
    order by (
      select count(*) from public.appointments a
      where a.barber_id = s.id
        and a.starts_at >= date_trunc('day', p_starts_at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
        and a.starts_at < (date_trunc('day', p_starts_at at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata'
        and a.status not in ('cancelled', 'rejected')
    ), s.id
    limit 1;
  if v_staff_id is null then raise exception 'That time is no longer available. Please choose another slot.' using errcode = '23P01'; end if;

  insert into public.appointments (customer_id, barber_id, status, starts_at, ends_at, source)
    values (v_customer_id, v_staff_id, 'requested', p_starts_at, v_ends_at, 'website')
    returning id into v_appointment_id;
  insert into public.appointment_items (appointment_id, service_id, service_name, unit_price_paise, duration_minutes)
    values (v_appointment_id, v_service.id, v_service.name, v_service.price_paise, v_service.duration_minutes);
  insert into public.message_consents (customer_id, channel, purpose, consented, source)
    values (v_customer_id, 'whatsapp', 'transactional', true, 'website_booking')
    on conflict (customer_id, channel, purpose)
      do update set consented = true, source = excluded.source, recorded_at = now();
  update public.customers
    set whatsapp_consent = true, consent_updated_at = now(), updated_at = now()
    where id = v_customer_id;
  return v_appointment_id;
end;
$$;

create or replace function public.flag_low_feedback()
returns trigger language plpgsql as $$
begin
  new.flagged_for_review := new.rating <= 3;
  return new;
end;
$$;

create trigger flag_low_feedback_before_insert before insert or update of rating
  on public.feedback for each row execute function public.flag_low_feedback();
create trigger create_profile_after_auth_signup after insert on auth.users
  for each row execute function public.handle_new_auth_user();

revoke all on function public.request_appointment(text, text, text, timestamptz, boolean) from public;
grant execute on function public.request_appointment(text, text, text, timestamptz, boolean) to anon, authenticated;

insert into public.services (name, slug, description, price_paise, duration_minutes, display_order) values
  ('The Signature Cut', 'signature-cut', 'Consultation · Cut · Finish', 19900, 30, 1),
  ('Beard Sculpt', 'beard-sculpt', 'Shape · Hot towel · Detail', 9900, 20, 2),
  ('The Full Ritual', 'full-ritual', 'Signature cut + beard sculpt · Introductory offer', 19900, 45, 3),
  ('Head & Shoulder Reset', 'head-shoulder-reset', 'A little room to unwind', 24900, 20, 4)
on conflict (slug) do nothing;

insert into public.message_schedules (event, delay_hours) values
  ('after_service', 0), ('satisfaction_check', 24), ('grooming_reminder', 360),
  ('rebooking_reminder', 600), ('comeback', 1080)
on conflict (event) do nothing;

create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger customers_updated_at before update on public.customers for each row execute function public.set_updated_at();
create trigger staff_updated_at before update on public.staff for each row execute function public.set_updated_at();
create trigger services_updated_at before update on public.services for each row execute function public.set_updated_at();
create trigger appointments_updated_at before update on public.appointments for each row execute function public.set_updated_at();
create trigger complaints_updated_at before update on public.complaints for each row execute function public.set_updated_at();
create trigger message_schedules_updated_at before update on public.message_schedules for each row execute function public.set_updated_at();
