alter table public.profiles
  add column if not exists email text;

alter table public.customers
  alter column phone drop not null;

update public.customers
  set email = lower(nullif(trim(email), ''))
  where email is not null;

do $$
begin
  if exists (
    select 1 from public.customers
    where email is not null
    group by lower(email)
    having count(*) > 1
  ) then
    raise exception 'Cannot enable verified email account linking: duplicate customer emails exist. Resolve duplicate customer email records, then reapply this migration.';
  end if;
  if exists (
    select 1 from public.profiles
    where email is not null
    group by lower(email)
    having count(*) > 1
  ) then
    raise exception 'Cannot enable email authentication: duplicate profile emails exist. Resolve duplicate profile email records, then reapply this migration.';
  end if;
end;
$$;

create unique index if not exists profiles_email_lower_uidx
  on public.profiles (lower(email))
  where email is not null;

create unique index if not exists customers_email_lower_uidx
  on public.customers (lower(email))
  where email is not null;

create or replace function public.sync_verified_auth_email(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth_user auth.users%rowtype;
  v_email text;
  v_name text;
  v_linked_profile uuid;
  v_customer_id uuid;
  v_email_customer_id uuid;
begin
  select * into v_auth_user from auth.users where id = p_user_id;
  if not found or v_auth_user.email_confirmed_at is null or v_auth_user.email is null then
    return;
  end if;

  v_email := lower(trim(v_auth_user.email));
  v_name := nullif(trim(v_auth_user.raw_user_meta_data ->> 'full_name'), '');
  perform pg_advisory_xact_lock(hashtext('auth-email:' || v_email));

  if exists (
    select 1 from public.profiles p
    where lower(p.email) = v_email and p.id <> p_user_id
  ) then
    raise exception 'This verified email is already linked to another profile'
      using errcode = '23505';
  end if;

  insert into public.profiles (id, full_name, email, role)
    values (p_user_id, coalesce(v_name, 'New customer'), v_email, 'customer')
    on conflict (id) do update
      set full_name = coalesce(v_name, public.profiles.full_name),
          email = excluded.email,
          updated_at = now();

  select id into v_customer_id from public.customers
    where profile_id = p_user_id for update;
  select id, profile_id into v_email_customer_id, v_linked_profile
    from public.customers
    where lower(email) = v_email
    for update;
  if v_linked_profile is not null and v_linked_profile <> p_user_id then
    raise exception 'This verified email is already linked to another customer account'
      using errcode = '23505';
  end if;

  if v_customer_id is not null then
    if v_email_customer_id is not null and v_email_customer_id <> v_customer_id then
      raise exception 'This email is already attached to another customer record. Contact the salon to link your visit history.'
        using errcode = '23505';
    end if;
    update public.customers
      set profile_id = p_user_id,
          full_name = coalesce(v_name, full_name),
          email = v_email,
          updated_at = now()
      where id = v_customer_id;
  elsif v_email_customer_id is not null then
    update public.customers
      set profile_id = p_user_id,
          full_name = coalesce(v_name, full_name),
          email = v_email,
          updated_at = now()
      where id = v_email_customer_id;
  else
    insert into public.customers (profile_id, full_name, email)
      values (p_user_id, coalesce(v_name, 'New customer'), v_email);
  end if;
end;
$$;

revoke all on function public.sync_verified_auth_email(uuid) from public, anon, authenticated;

create or replace function public.handle_verified_auth_email()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email_confirmed_at is not null then
    perform public.sync_verified_auth_email(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists create_profile_after_verified_phone on auth.users;
drop trigger if exists create_profile_after_auth_signup on auth.users;
drop trigger if exists create_profile_after_verified_email on auth.users;
create trigger create_profile_after_verified_email
  after insert or update of email_confirmed_at, email on auth.users
  for each row
  when (new.email_confirmed_at is not null)
  execute function public.handle_verified_auth_email();

do $$
declare
  v_user_id uuid;
begin
  for v_user_id in
    select id from auth.users
    where email is not null and email_confirmed_at is not null
  loop
    perform public.sync_verified_auth_email(v_user_id);
  end loop;
end;
$$;

drop function if exists public.request_appointment(text, text, text, timestamptz, boolean);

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
  v_customer_profile uuid;
  v_service public.services%rowtype;
  v_staff_id uuid;
  v_appointment_id uuid;
  v_ends_at timestamptz;
begin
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
  if p_phone is null and p_email is null then
    raise exception 'Provide an email address or contact phone number' using errcode = '22023';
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

    select id into v_customer_id from public.customers
      where profile_id = (select auth.uid()) for update;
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
  else
    if p_email is not null then
      perform pg_advisory_xact_lock(hashtext('booking-email:' || lower(trim(p_email))));
      select id, profile_id into v_customer_id, v_customer_profile
        from public.customers where lower(email) = lower(trim(p_email)) for update;
    end if;
    if v_customer_id is null and p_phone is not null then
      perform pg_advisory_xact_lock(hashtext('booking-phone:' || p_phone));
      select id, profile_id into v_customer_id, v_customer_profile
        from public.customers where phone = p_phone for update;
    end if;
    if v_customer_profile is not null then
      raise exception 'Sign in with your verified email to book using an existing customer contact' using errcode = '42501';
    end if;
    if v_customer_id is null then
      insert into public.customers (full_name, email, phone)
        values (trim(p_full_name), nullif(lower(trim(p_email)), ''), p_phone)
        returning id into v_customer_id;
    else
      update public.customers
        set email = coalesce(nullif(lower(trim(p_email)), ''), email),
            phone = coalesce(p_phone, phone),
            updated_at = now()
        where id = v_customer_id;
    end if;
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

revoke all on function public.request_appointment(text, text, text, text, timestamptz, boolean) from public;
grant execute on function public.request_appointment(text, text, text, text, timestamptz, boolean) to anon, authenticated;
