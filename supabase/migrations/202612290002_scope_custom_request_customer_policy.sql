revoke all on function public.is_verified_customer() from public, anon;
grant execute on function public.is_verified_customer() to authenticated;

drop policy if exists "Customers submit own custom service requests"
  on public.custom_service_requests;
create policy "Customers submit own custom service requests"
  on public.custom_service_requests for insert to authenticated
  with check (
    customer_id = (select auth.uid())
    and public.is_verified_customer()
    and lower(contact_email) = lower((select auth.jwt() ->> 'email'))
  );
