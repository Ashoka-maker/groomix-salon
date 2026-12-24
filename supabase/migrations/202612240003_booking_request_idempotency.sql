-- Persist request IDs for every appointment submission without adding guest
-- contact data to the customer-linked booking records.
lock table public.appointments, public.guest_booking_contacts in share row exclusive mode;

create table public.appointment_booking_requests (
  request_id uuid primary key,
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  customer_profile_id uuid references public.profiles(id) on delete set null,
  request_payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.appointment_booking_requests enable row level security;
revoke all on public.appointment_booking_requests from public, anon, authenticated;

insert into public.appointment_booking_requests (
  request_id,
  appointment_id,
  customer_profile_id,
  request_payload
)
select
  gbc.request_id,
  gbc.appointment_id,
  null,
  jsonb_build_object(
    'full_name', null,
    'phone', null,
    'email', null,
    'service_slug', gbc.service_slug,
    'starts_at_epoch', extract(epoch from gbc.requested_starts_at),
    'contact_consent', true
  )
from public.guest_booking_contacts gbc;

create or replace function public.request_appointment(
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
  v_existing_booking public.appointment_booking_requests%rowtype;
  v_existing_guest public.guest_booking_contacts%rowtype;
  v_request_payload jsonb;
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

  if v_user_id is not null then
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
  end if;

  v_request_payload := jsonb_build_object(
    'full_name', case when v_user_id is null then null else trim(p_full_name) end,
    'phone', case when v_user_id is null then null else p_phone end,
    'email', case when v_user_id is null then null else lower(trim(coalesce(p_email, ''))) end,
    'service_slug', p_service_slug,
    'starts_at_epoch', extract(epoch from p_starts_at),
    'contact_consent', p_contact_consent
  );

  perform pg_advisory_xact_lock(hashtext('groomix-owner-managed-booking'));

  select * into v_existing_booking
  from public.appointment_booking_requests
  where request_id = p_request_id;
  if found then
    if v_existing_booking.customer_profile_id is distinct from v_user_id
      or v_existing_booking.request_payload <> v_request_payload then
      raise exception 'This booking reference was already used for different appointment details'
        using errcode = '22023';
    end if;

    if v_user_id is null then
      select * into v_existing_guest
      from public.guest_booking_contacts
      where request_id = p_request_id
        and appointment_id = v_existing_booking.appointment_id;
      if not found
        or v_existing_guest.full_name <> trim(p_full_name)
        or v_existing_guest.phone <> p_phone
        or v_existing_guest.service_slug <> p_service_slug
        or v_existing_guest.requested_starts_at <> p_starts_at then
        raise exception 'This booking reference was already used for different appointment details'
          using errcode = '22023';
      end if;
    end if;

    return v_existing_booking.appointment_id;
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

  if v_user_id is null then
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

  insert into public.appointment_booking_requests (
    request_id, appointment_id, customer_profile_id, request_payload
  ) values (
    p_request_id, v_appointment_id, v_user_id, v_request_payload
  );

  return v_appointment_id;
end;
$$;

create or replace function public.get_appointment_request_status(
  p_request_id uuid,
  p_appointment_id uuid
)
returns public.appointment_status
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.appointment_status;
begin
  select a.status into v_status
  from public.appointment_booking_requests r
  join public.appointments a on a.id = r.appointment_id
  where r.request_id = p_request_id
    and r.appointment_id = p_appointment_id;

  if not found then
    raise exception 'Booking reference was not found' using errcode = 'P0002';
  end if;

  return v_status;
end;
$$;

revoke all on function public.request_appointment(text, text, text, text, timestamptz, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.request_appointment(text, text, text, text, timestamptz, boolean, uuid)
  to anon, authenticated;

revoke all on function public.get_appointment_request_status(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.get_appointment_request_status(uuid, uuid)
  to anon, authenticated;

notify pgrst, 'reload schema';
