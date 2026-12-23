create or replace function public.request_appointment(
  p_full_name text,
  p_phone text,
  p_email text,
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
  v_verified_email text;
  v_service public.services%rowtype;
  v_appointment_id uuid;
  v_ends_at timestamptz;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in with your customer account before booking' using errcode = '42501';
  end if;
  if p_contact_consent is not true then
    raise exception 'Consent is required for appointment-related contact' using errcode = '22023';
  end if;
  if length(trim(p_full_name)) < 2 or length(trim(p_full_name)) > 120 then
    raise exception 'Please enter a valid name' using errcode = '22023';
  end if;
  if p_phone is not null and p_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Please enter a valid 10-digit Indian contact number' using errcode = '22023';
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

  if not exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'customer' and active
  ) then
    raise exception 'Only an active customer account can book online' using errcode = '42501';
  end if;
  select lower(email) into v_verified_email
  from auth.users
  where id = (select auth.uid()) and email_confirmed_at is not null;
  if v_verified_email is null then
    raise exception 'Verify your email address before booking from your account' using errcode = '42501';
  end if;
  if p_email is not null and lower(trim(p_email)) <> v_verified_email then
    raise exception 'Use the verified email address on your customer account' using errcode = '22023';
  end if;
  p_email := v_verified_email;

  perform pg_advisory_xact_lock(hashtext('groomix-owner-managed-booking'));
  select id into v_customer_id
  from public.customers
  where profile_id = (select auth.uid())
  for update;
  if v_customer_id is null then
    insert into public.customers (profile_id, full_name, email, phone)
    values ((select auth.uid()), trim(p_full_name), p_email, p_phone)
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

  insert into public.appointments (
    customer_id, barber_id, status, starts_at, ends_at, source, contact_consent, contact_consent_at
  ) values (
    v_customer_id, null, 'requested', p_starts_at, v_ends_at, 'website', true, now()
  ) returning id into v_appointment_id;

  insert into public.appointment_items (appointment_id, service_id, service_name, unit_price_paise, duration_minutes)
  values (v_appointment_id, v_service.id, v_service.name, v_service.price_paise, v_service.duration_minutes);
  return v_appointment_id;
end;
$$;

revoke all on function public.request_appointment(text, text, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.request_appointment(text, text, text, text, timestamptz, boolean) to authenticated;

create or replace function public.set_appointment_status(
  p_appointment_id uuid,
  p_status public.appointment_status
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_status public.appointment_status;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_role public.app_role;
begin
  select role into v_role from public.profiles
  where id = (select auth.uid()) and active;
  if v_role is null or v_role not in ('owner', 'admin', 'receptionist') then
    raise exception 'You are not allowed to manage appointments' using errcode = '42501';
  end if;
  if p_status not in ('confirmed', 'rejected', 'cancelled', 'completed') then
    raise exception 'Unsupported appointment status change' using errcode = '22023';
  end if;

  select status, starts_at, ends_at into v_current_status, v_starts_at, v_ends_at
  from public.appointments
  where id = p_appointment_id
  for update;
  if not found then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;
  if not (
    (v_current_status = 'requested' and p_status in ('confirmed', 'rejected', 'cancelled'))
    or (v_current_status = 'confirmed' and p_status in ('completed', 'cancelled'))
    or (v_current_status in ('checked_in', 'in_service') and p_status in ('completed', 'cancelled'))
  ) then
    raise exception 'This appointment cannot move from % to %', v_current_status, p_status
      using errcode = '22023';
  end if;
  if p_status = 'confirmed' and v_starts_at <= now() then
    raise exception 'A past appointment cannot be confirmed. Reschedule it first.' using errcode = '22023';
  end if;
  if p_status = 'completed' and v_ends_at > now() then
    raise exception 'An appointment cannot be completed before its scheduled end time' using errcode = '22023';
  end if;

  update public.appointments set status = p_status where id = p_appointment_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'appointment.status_changed', 'appointment', p_appointment_id,
    jsonb_build_object('from', v_current_status, 'to', p_status));
end;
$$;

revoke all on function public.set_appointment_status(uuid, public.appointment_status) from public, anon;
grant execute on function public.set_appointment_status(uuid, public.appointment_status) to authenticated;
