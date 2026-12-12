alter table public.appointments
  add column if not exists contact_consent boolean not null default false,
  add column if not exists contact_consent_at timestamptz;

with revoked_consent as (
  update public.message_consents
    set consented = false, source = 'revoked_invalid_website_consent', recorded_at = now()
    where channel = 'whatsapp' and purpose = 'transactional' and source = 'website_booking'
    returning customer_id
)
update public.customers c
  set whatsapp_consent = false, consent_updated_at = now()
  where c.id in (select customer_id from revoked_consent)
    and not exists (
      select 1 from public.message_consents mc
      where mc.customer_id = c.id and mc.channel = 'whatsapp' and mc.consented = true
    );

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_name text;
  v_phone text;
  v_existing_profile uuid;
begin
  if new.phone_confirmed_at is null then
    return new;
  end if;
  v_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'New customer');
  v_phone := nullif(regexp_replace(coalesce(new.phone, ''), '^\+91', ''), '');
  if v_phone !~ '^[6-9][0-9]{9}$' then v_phone := null; end if;

  insert into public.profiles (id, full_name, phone, role)
    values (new.id, v_name, v_phone, 'customer')
    on conflict (id) do update
      set full_name = excluded.full_name,
          phone = coalesce(excluded.phone, public.profiles.phone),
          updated_at = now();

  if v_phone is not null then
    perform pg_advisory_xact_lock(hashtext('auth-phone:' || v_phone));
    select profile_id into v_existing_profile
      from public.customers where phone = v_phone for update;
    if v_existing_profile is not null and v_existing_profile <> new.id then
      raise exception 'That verified phone number is linked to another customer account'
        using errcode = '23505';
    end if;
    insert into public.customers (profile_id, full_name, phone)
      values (new.id, v_name, v_phone)
      on conflict (phone) do update
        set profile_id = excluded.profile_id,
            full_name = excluded.full_name,
            updated_at = now()
        where public.customers.profile_id is null
          or public.customers.profile_id = excluded.profile_id;
  end if;
  return new;
end;
$$;

update public.customers c
  set profile_id = null
  where c.profile_id in (
    select u.id from auth.users u where u.phone_confirmed_at is null
  );

drop trigger if exists create_profile_after_auth_signup on auth.users;
create trigger create_profile_after_verified_phone
  after insert or update of phone_confirmed_at on auth.users
  for each row
  when (new.phone_confirmed_at is not null)
  execute function public.handle_new_auth_user();

drop policy if exists "Staff manage appointments" on public.appointments;
create policy "Staff read appointments" on public.appointments for select
  using (public.can_view_appointment(id));

drop policy if exists "Staff manage appointment items" on public.appointment_items;
create policy "Staff read appointment items" on public.appointment_items for select
  using (public.can_view_appointment(appointment_id));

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
  v_verified_phone text;
  v_service public.services%rowtype;
  v_staff_id uuid;
  v_appointment_id uuid;
  v_ends_at timestamptz;
begin
  if p_contact_consent is not true then
    raise exception 'Consent is required for appointment-related contact' using errcode = '22023';
  end if;
  if length(trim(p_full_name)) < 2 or length(trim(p_full_name)) > 120
    or p_phone !~ '^[6-9][0-9]{9}$' then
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
  if (select auth.uid()) is not null then
    v_verified_phone := nullif(regexp_replace(coalesce(auth.jwt() ->> 'phone', ''), '^\+91', ''), '');
    if v_verified_phone is distinct from p_phone then
      raise exception 'Use the verified mobile number on your customer account' using errcode = '22023';
    end if;
    insert into public.customers (profile_id, full_name, phone)
      values ((select auth.uid()), trim(p_full_name), p_phone)
      on conflict (phone) do update set updated_at = now()
      returning id into v_customer_id;
    if not exists (
      select 1 from public.customers
      where id = v_customer_id and profile_id = (select auth.uid())
    ) then
      raise exception 'This phone number is already associated with another account' using errcode = '23505';
    end if;
  else
    insert into public.customers (full_name, phone)
      values (trim(p_full_name), p_phone)
      on conflict (phone) do update set updated_at = now()
      returning id into v_customer_id;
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

  insert into public.appointments (
    customer_id, barber_id, status, starts_at, ends_at, source, contact_consent, contact_consent_at
  ) values (
    v_customer_id, v_staff_id, 'requested', p_starts_at, v_ends_at, 'website', true, now()
  ) returning id into v_appointment_id;

  insert into public.appointment_items (appointment_id, service_id, service_name, unit_price_paise, duration_minutes)
    values (v_appointment_id, v_service.id, v_service.name, v_service.price_paise, v_service.duration_minutes);
  return v_appointment_id;
end;
$$;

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
  v_role public.app_role;
begin
  select role into v_role from public.profiles
    where id = (select auth.uid()) and active = true;
  if v_role is null or v_role not in ('owner', 'admin', 'receptionist') then
    raise exception 'You are not allowed to manage appointments' using errcode = '42501';
  end if;
  if p_status not in ('confirmed', 'cancelled', 'completed') then
    raise exception 'Unsupported appointment status change' using errcode = '22023';
  end if;

  select status into v_current_status from public.appointments
    where id = p_appointment_id for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;

  if not (
    (v_current_status = 'requested' and p_status in ('confirmed', 'cancelled'))
    or (v_current_status = 'confirmed' and p_status in ('completed', 'cancelled'))
    or (v_current_status in ('checked_in', 'in_service') and p_status in ('completed', 'cancelled'))
  ) then
    raise exception 'This appointment cannot move from % to %', v_current_status, p_status
      using errcode = '22023';
  end if;

  update public.appointments set status = p_status where id = p_appointment_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values ((select auth.uid()), 'appointment.status_changed', 'appointment', p_appointment_id,
      jsonb_build_object('from', v_current_status, 'to', p_status));
end;
$$;

revoke all on function public.request_appointment(text, text, text, timestamptz, boolean) from public;
grant execute on function public.request_appointment(text, text, text, timestamptz, boolean) to anon, authenticated;
revoke all on function public.set_appointment_status(uuid, public.appointment_status) from public;
grant execute on function public.set_appointment_status(uuid, public.appointment_status) to authenticated;
