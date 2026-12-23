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
  if mod(
    extract(epoch from (p_starts_at at time zone 'Asia/Kolkata')::time),
    1800
  ) <> 0 then
    raise exception 'Appointment start times must be on a 30-minute interval'
      using errcode = '22023';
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

revoke all on function public.reschedule_appointment(uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_appointment(uuid, timestamptz) to authenticated;
