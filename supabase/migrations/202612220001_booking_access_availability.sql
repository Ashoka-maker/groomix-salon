-- Limit online appointment creation to signed-in users and provide public
-- availability without exposing appointment or customer records.
revoke all on function public.request_appointment(text, text, text, text, timestamptz, boolean) from public, anon;
grant execute on function public.request_appointment(text, text, text, text, timestamptz, boolean) to authenticated;

-- Prevent services with zero prices from being activated and price-approved.
-- NOT VALID preserves any pre-existing records while enforcing future writes.
alter table public.services
  add constraint services_public_price_positive
  check ((not active or price_approved) and (not price_approved or price_paise > 0))
  not valid;

create or replace function public.enforce_positive_service_price()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.services s
    where s.id = new.service_id
      and s.price_paise > 0
      and s.active
      and s.price_approved
  ) then
    raise exception 'Appointments require an active service with an approved positive price'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists appointment_items_positive_price_guard on public.appointment_items;
create trigger appointment_items_positive_price_guard
  before insert or update of service_id, unit_price_paise, duration_minutes
  on public.appointment_items
  for each row execute function public.enforce_positive_service_price();

revoke all on function public.enforce_positive_service_price() from public, anon, authenticated;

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
      and exists (
        select 1
        from public.staff s
        where s.active
          and s.role = 'barber'
          and not exists (
            select 1
            from public.appointments a
            where a.barber_id = s.id
              and a.status not in ('cancelled', 'rejected')
              and tstzrange(a.starts_at, a.ends_at, '[)')
                && tstzrange(
                  candidates.starts_at,
                  candidates.starts_at + make_interval(mins => v_duration_minutes),
                  '[)'
                )
          )
      )
    order by candidates.starts_at;
end;
$$;

revoke all on function public.get_available_appointment_slots(text, date) from public;
grant execute on function public.get_available_appointment_slots(text, date) to anon, authenticated;
