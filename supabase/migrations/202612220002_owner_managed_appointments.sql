-- Move appointment capacity from individual barbers to the salon as a whole.
-- Run through the normal transactional Supabase migration workflow.
lock table public.appointments in share row exclusive mode;

do $$
declare
  v_conflicts text;
  v_conflict_count bigint;
begin
  select count(*)
  into v_conflict_count
  from public.appointments a
  join public.appointments b
    on a.id < b.id
    and tstzrange(a.starts_at, a.ends_at, '[)')
      && tstzrange(b.starts_at, b.ends_at, '[)')
  where a.status in ('requested', 'confirmed', 'checked_in', 'in_service')
    and b.status in ('requested', 'confirmed', 'checked_in', 'in_service');

  if v_conflict_count > 0 then
    select string_agg(
      format('%s overlaps %s', conflict_pair.appointment_a, conflict_pair.appointment_b),
      '; '
    )
    into v_conflicts
    from (
      select a.id as appointment_a, b.id as appointment_b
      from public.appointments a
      join public.appointments b
        on a.id < b.id
        and tstzrange(a.starts_at, a.ends_at, '[)')
          && tstzrange(b.starts_at, b.ends_at, '[)')
      where a.status in ('requested', 'confirmed', 'checked_in', 'in_service')
        and b.status in ('requested', 'confirmed', 'checked_in', 'in_service')
      order by a.starts_at, a.id, b.id
      limit 25
    ) conflict_pair;

    raise exception 'Cannot add salon-wide booking protection. Found % overlapping reserving appointment pairs; first conflicts: %', v_conflict_count, v_conflicts
      using errcode = '23P01';
  end if;
end;
$$;

alter table public.appointments
  add constraint appointments_no_salon_overlap
  exclude using gist (
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status in ('requested', 'confirmed', 'checked_in', 'in_service'));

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

create or replace function public.get_available_appointment_slots(
  p_service_slug text,
  p_date date
)
returns table (slot timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_duration_minutes integer;
  v_today date;
begin
  v_today := (now() at time zone 'Asia/Kolkata')::date;
  if p_date is null or p_date < v_today or p_date > v_today + 90 then
    raise exception 'Choose a date from today through the next 90 days' using errcode = '22023';
  end if;
  if extract(isodow from p_date) = 2 then
    raise exception 'The salon is closed on Tuesdays' using errcode = '22023';
  end if;

  select s.duration_minutes into v_duration_minutes
  from public.services s
  where s.slug = p_service_slug
    and s.active
    and s.price_approved
    and s.price_paise > 0;
  if not found then
    raise exception 'This service is unavailable or its price is not approved' using errcode = '22023';
  end if;

  return query
    with candidates as (
      select (p_date::timestamp + time '06:00' + make_interval(mins => n::integer * 30))
        at time zone 'Asia/Kolkata' as starts_at
      from generate_series(0, 29) as slots(n)
    )
    select candidates.starts_at
    from candidates
    where candidates.starts_at > now()
      and candidates.starts_at + make_interval(mins => v_duration_minutes)
        <= (p_date::timestamp + time '21:00') at time zone 'Asia/Kolkata'
      and not exists (
        select 1
        from public.appointments a
        where a.status in ('requested', 'confirmed', 'checked_in', 'in_service')
          and tstzrange(a.starts_at, a.ends_at, '[)')
            && tstzrange(
              candidates.starts_at,
              candidates.starts_at + make_interval(mins => v_duration_minutes),
              '[)'
            )
      )
    order by candidates.starts_at;
end;
$$;

revoke all on function public.get_available_appointment_slots(text, date) from public;
grant execute on function public.get_available_appointment_slots(text, date) to anon, authenticated;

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

  select status, starts_at into v_current_status, v_starts_at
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

  update public.appointments set status = p_status where id = p_appointment_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'appointment.status_changed', 'appointment', p_appointment_id,
    jsonb_build_object('from', v_current_status, 'to', p_status));
end;
$$;

create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz
)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_status public.appointment_status;
  v_old_starts_at timestamptz;
  v_old_ends_at timestamptz;
  v_duration_minutes integer;
  v_ends_at timestamptz;
  v_role public.app_role;
begin
  select role into v_role from public.profiles
  where id = (select auth.uid()) and active;
  if v_role is null or v_role not in ('owner', 'admin', 'receptionist') then
    raise exception 'You are not allowed to reschedule appointments' using errcode = '42501';
  end if;
  if p_starts_at is null or p_starts_at <= now() or p_starts_at > now() + interval '90 days' then
    raise exception 'Choose an appointment time within the next 90 days' using errcode = '22023';
  end if;
  if extract(isodow from p_starts_at at time zone 'Asia/Kolkata') = 2
    or (p_starts_at at time zone 'Asia/Kolkata')::time < time '06:00'
    or (p_starts_at at time zone 'Asia/Kolkata')::time >= time '21:00' then
    raise exception 'The salon is closed at that time' using errcode = '22023';
  end if;

  select a.status, a.starts_at, a.ends_at
  into v_current_status, v_old_starts_at, v_old_ends_at
  from public.appointments a
  where a.id = p_appointment_id
  for update;
  if not found then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;
  if v_current_status not in ('requested', 'confirmed') then
    raise exception 'Only pending or confirmed appointments can be rescheduled' using errcode = '22023';
  end if;

  select sum(ai.duration_minutes)::integer into v_duration_minutes
  from public.appointment_items ai
  where ai.appointment_id = p_appointment_id;
  if v_duration_minutes is null or v_duration_minutes <= 0 then
    raise exception 'Appointment service duration could not be verified' using errcode = '22023';
  end if;
  v_ends_at := p_starts_at + make_interval(mins => v_duration_minutes);
  if (v_ends_at at time zone 'Asia/Kolkata')::date
      <> (p_starts_at at time zone 'Asia/Kolkata')::date
    or (v_ends_at at time zone 'Asia/Kolkata')::time > time '21:00' then
    raise exception 'The service must finish by 9:00 PM India time' using errcode = '22023';
  end if;

  update public.appointments
  set starts_at = p_starts_at, ends_at = v_ends_at
  where id = p_appointment_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'appointment.rescheduled', 'appointment', p_appointment_id,
    jsonb_build_object(
      'status', v_current_status,
      'from_starts_at', v_old_starts_at,
      'from_ends_at', v_old_ends_at,
      'to_starts_at', p_starts_at,
      'to_ends_at', v_ends_at
    ));

  return query select p_starts_at, v_ends_at;
end;
$$;

revoke all on function public.set_appointment_status(uuid, public.appointment_status) from public, anon;
grant execute on function public.set_appointment_status(uuid, public.appointment_status) to authenticated;
revoke all on function public.reschedule_appointment(uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_appointment(uuid, timestamptz) to authenticated;
