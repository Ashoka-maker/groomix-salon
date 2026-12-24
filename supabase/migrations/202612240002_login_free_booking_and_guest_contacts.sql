-- Store public-booking contact details separately from authenticated customer records.
alter table public.appointments
  alter column customer_id drop not null;

create table public.guest_booking_contacts (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  request_id uuid not null unique,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  service_slug text not null references public.services(slug) on update cascade on delete restrict,
  requested_starts_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index guest_booking_contacts_phone_created_idx
  on public.guest_booking_contacts (phone, created_at desc);

alter table public.guest_booking_contacts enable row level security;

drop policy if exists "Salon staff read guest booking contacts" on public.guest_booking_contacts;
create policy "Salon staff read guest booking contacts"
  on public.guest_booking_contacts for select
  using (public.can_manage_customers());

revoke all on public.guest_booking_contacts from public, anon, authenticated;
grant select on public.guest_booking_contacts to authenticated;

drop function if exists public.request_appointment(text, text, text, text, timestamptz, boolean);

create function public.request_appointment(
  p_full_name text,
  p_phone text,
  p_email text,
  p_service_slug text,
  p_starts_at timestamptz,
  p_contact_consent boolean,
  p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_customer_id uuid;
  v_verified_email text;
  v_service public.services%rowtype;
  v_appointment_id uuid;
  v_ends_at timestamptz;
  v_existing_request public.guest_booking_contacts%rowtype;
begin
  if p_request_id is null then
    raise exception 'A booking request reference is required' using errcode = '22023';
  end if;
  if p_contact_consent is not true then
    raise exception 'Consent is required for appointment-related contact' using errcode = '22023';
  end if;
  if length(trim(p_full_name)) < 2 or length(trim(p_full_name)) > 120 then
    raise exception 'Please enter a valid name' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Please enter a valid 10-digit Indian mobile number' using errcode = '22023';
  end if;
  if p_email is not null and (length(trim(p_email)) > 254 or trim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$') then
    raise exception 'Please enter a valid email address' using errcode = '22023';
  end if;
  if p_starts_at <= now() or p_starts_at > now() + interval '90 days' then
    raise exception 'Choose an appointment time within the next 90 days' using errcode = '22023';
  end if;
  if extract(isodow from p_starts_at at time zone 'Asia/Kolkata') = 2
    or (p_starts_at at time zone 'Asia/Kolkata')::time < time '06:00'
    or (p_starts_at at time zone 'Asia/Kolkata')::time >= time '21:00' then
    raise exception 'The salon is closed at that time' using errcode = '22023';
  end if;
  if mod(
    extract(epoch from (p_starts_at at time zone 'Asia/Kolkata')::time),
    1800
  ) <> 0 then
    raise exception 'Appointment start times must be on a 30-minute interval' using errcode = '22023';
  end if;

  select * into v_service
  from public.services
  where slug = p_service_slug
    and active
    and price_approved
    and price_paise > 0;
  if not found then
    raise exception 'This service is not currently available or its price is not approved' using errcode = '22023';
  end if;
  v_ends_at := p_starts_at + make_interval(mins => v_service.duration_minutes);
  if (v_ends_at at time zone 'Asia/Kolkata')::date
      <> (p_starts_at at time zone 'Asia/Kolkata')::date
    or (v_ends_at at time zone 'Asia/Kolkata')::time > time '21:00' then
    raise exception 'The service must finish by 9:00 PM India time' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('groomix-owner-managed-booking'));

  if v_user_id is null then
    select * into v_existing_request
    from public.guest_booking_contacts
    where request_id = p_request_id;
    if found then
      if v_existing_request.full_name = trim(p_full_name)
        and v_existing_request.phone = p_phone
        and v_existing_request.service_slug = p_service_slug
        and v_existing_request.requested_starts_at = p_starts_at then
        return v_existing_request.appointment_id;
      end if;
      raise exception 'This booking reference was already used for different appointment details'
        using errcode = '22023';
    end if;

    if (
      select count(*)
      from public.guest_booking_contacts gbc
      join public.appointments a on a.id = gbc.appointment_id
      where gbc.phone = p_phone
        and a.created_at >= now() - interval '24 hours'
        and a.status not in ('cancelled', 'rejected')
    ) >= 3 then
      raise exception 'Please call the salon to make another request today' using errcode = '22023';
    end if;
  else
    if not exists (
      select 1 from public.profiles
      where id = v_user_id and role = 'customer' and active
    ) then
      raise exception 'Only an active customer account can book online' using errcode = '42501';
    end if;
    select lower(email) into v_verified_email
    from auth.users
    where id = v_user_id and email_confirmed_at is not null;
    if v_verified_email is null then
      raise exception 'Verify your email address before booking from your account' using errcode = '42501';
    end if;
    if p_email is not null and lower(trim(p_email)) <> v_verified_email then
      raise exception 'Use the verified email address on your customer account' using errcode = '22023';
    end if;
    p_email := v_verified_email;

    select id into v_customer_id
    from public.customers
    where profile_id = v_user_id
    for update;
    if v_customer_id is null then
      insert into public.customers (profile_id, full_name, email, phone)
      values (v_user_id, trim(p_full_name), p_email, p_phone)
      returning id into v_customer_id;
    else
      update public.customers
      set full_name = trim(p_full_name),
          email = p_email,
          phone = coalesce(p_phone, phone),
          updated_at = now()
      where id = v_customer_id;
    end if;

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
  end if;

  insert into public.appointments (
    customer_id, barber_id, status, starts_at, ends_at, source, contact_consent, contact_consent_at
  ) values (
    v_customer_id, null, 'requested', p_starts_at, v_ends_at, 'website', true, now()
  ) returning id into v_appointment_id;

  insert into public.appointment_items (appointment_id, service_id, service_name, unit_price_paise, duration_minutes)
  values (v_appointment_id, v_service.id, v_service.name, v_service.price_paise, v_service.duration_minutes);

  if v_user_id is null then
    insert into public.guest_booking_contacts (
      appointment_id, request_id, full_name, phone, service_slug, requested_starts_at
    ) values (
      v_appointment_id, p_request_id, trim(p_full_name), p_phone, p_service_slug, p_starts_at
    );
  end if;

  return v_appointment_id;
end;
$$;

revoke all on function public.request_appointment(text, text, text, text, timestamptz, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.request_appointment(text, text, text, text, timestamptz, boolean, uuid)
  to anon, authenticated;

notify pgrst, 'reload schema';
