alter table public.custom_service_requests
  alter column customer_id drop not null,
  alter column contact_email drop not null;

drop policy if exists "Guests submit custom service requests" on public.custom_service_requests;
create policy "Guests submit custom service requests"
  on public.custom_service_requests for insert to anon
  with check (
    customer_id is null
    and contact_email is null
    and id is not null
    and status = 'pending'
    and approved_price_paise is null
    and approved_duration_minutes is null
    and reviewed_by is null
    and reviewed_at is null
    and length(trim(contact_name)) between 2 and 120
    and contact_phone ~ '^[6-9][0-9]{9}$'
  );

grant insert (id, service_name, requirements, contact_name, contact_phone)
  on public.custom_service_requests to anon;
