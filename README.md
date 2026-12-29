# GROOMIX — Men's Grooming Salon

A single-location men's grooming salon website in Hyderabad, India. GROOMIX's tagline is “Look Sharp. Feel Confident.” The public menu and appointment requests use Supabase when configured. Guests can book with a name and mobile number without an account; signed-in customers keep account-linked appointment history and cancellation. Staff access uses verified email Magic Links, and appointment status changes are database-guarded. WhatsApp click-to-chat opens a prefilled message after a booking is saved, but the customer must press Send. Payment, billing/POS, CRM search and reports are not enabled.

The provided salon contact is Ashoka: `9663427720`, `ashoka6031@gmail.com`, Instagram `@ashoka.555555`. The exact street address has not been provided and remains clearly marked as pending confirmation. Business hours are Wednesday–Monday, 6:00 AM–9:00 PM India time; Tuesday is closed.

## Run locally

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

`.env.local` is gitignored. The checked-in `.env.example` contains placeholders only. Do not copy a Supabase `service_role` key into any `NEXT_PUBLIC_*` variable; this application does not need or use a service-role key.

## Vercel deployment preparation

The project is prepared for deployment on Vercel, but it has **not** been deployed or publicly tested. No domain has been purchased and no second project should be created. Connect the existing source repository to a Vercel project and use the free `*.vercel.app` URL assigned by Vercel.

Configure these values in Vercel Project Settings → Environment Variables for the Production environment (and Preview/Development if needed):

- `NEXT_PUBLIC_SUPABASE_URL`: the existing Supabase project URL.
- Either `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the corresponding public anon/publishable key. The app accepts either variable name.
- `NEXT_PUBLIC_SITE_URL`: the assigned `https://<project>.vercel.app` site URL, included as a deployment reference.

Only the Supabase URL and public anon/publishable key belong in `NEXT_PUBLIC_*`. Never configure or expose the Supabase `service_role` key in the browser or a `NEXT_PUBLIC_*` variable. The `.env.local` file is ignored by git and must not be uploaded as a deployment artifact.

Set the production URL as the Supabase Authentication Site URL and allow `https://groomix-salon.vercel.app/auth/callback**` in Authentication → URL Configuration → Redirect URLs so the callback's safe return-path query is accepted. Add preview or local callback URLs only when those environments need to be tested. The app sends Magic Links back to the origin where the request started. Verify link delivery, callback/session exchange, booking, and protected customer/staff routes before announcing a launch.

## Supabase setup required

This repository has **not** been tested against your Supabase project. Live features stay unavailable until the following are completed:

1. Create a Supabase project and open **Project Settings → API**.
2. Set `NEXT_PUBLIC_SUPABASE_URL` to the project URL and either `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the anon/publishable key in `.env.local`. The application accepts either name. These are designed for browser use; Row Level Security remains the access boundary. Do not add a service-role key.
3. Apply only migrations that have not already been applied, in order:
   - `supabase/migrations/202612110001_initial_schema.sql`
   - `supabase/migrations/202612110002_auth_booking_admin.sql`
   - `supabase/migrations/202612110003_email_otp_auth.sql`
   - `supabase/migrations/202612120001_hours_services_feedback.sql`
   - `supabase/migrations/202612120002_correct_booking_hours_services.sql`
   - `supabase/migrations/202612220001_booking_access_availability.sql`
   - `supabase/migrations/202612220002_owner_managed_appointments.sql`
   - `supabase/migrations/202612220003_booking_interval_completion_guard.sql`
   - `supabase/migrations/202612220004_reschedule_interval_guard.sql`
   - `supabase/migrations/202612240001_custom_service_requests_and_service_menu.sql`
   - `supabase/migrations/202612240002_login_free_booking_and_guest_contacts.sql`
   - `supabase/migrations/202612240003_booking_request_idempotency.sql`
   - `supabase/migrations/202612290001_guest_custom_service_requests.sql`
   - `supabase/migrations/202612290002_scope_custom_request_customer_policy.sql`

   Never replay or replace an applied migration. Migration `202612240001` idempotently adds the new introductory services only when neither their name nor slug already exists, and creates the customer custom-request and owner-review workflow. It does not update existing service rows. Apply and test pending migrations in a staging project first.
4. Migration `202612120001_hours_services_feedback.sql` adds service categories and owner price approval, and enables private customer feedback, moderation, review display and cancellation. It marks existing service prices unapproved. Sign in as owner/admin, review the service menu, and explicitly approve and activate services before online booking is available.
5. Owner/staff authentication uses Supabase email Magic Links. Keep email confirmation enabled and allow the production `/auth/callback` URL in **Authentication → URL Configuration**. Public appointment booking does not use customer authentication or email confirmation. No phone/SMS provider or Twilio configuration is used.
6. Appointment availability is salon-wide: one appointment at a time across the salon. No barber accounts or barber records are required for online booking.
7. To provision the first owner, register and verify their email through `/register`, then run this trusted-owner SQL in the Supabase SQL Editor using that user’s auth UUID:

   ```sql
   update public.profiles
   set role = 'owner', active = true
   where id = 'AUTH_USER_UUID';
   ```

   Find the verified UUID in **Authentication → Users**. Use owner-controlled, trusted provisioning for all staff roles; public registration can only create customer accounts.
8. Restart the Next.js server after setting `.env.local`. On staging, submit a public booking with a name and mobile number, confirm it appears in Supabase and its time becomes unavailable, then verify the WhatsApp click-to-chat message is prefilled and requires a manual Send. Sign in at `/admin/login` with the provisioned staff email and test confirm/reject/cancel/reschedule/complete, custom service review, and feedback moderation.

Staff must have a verified email identity to use the admin dashboard. Provision each trusted staff role by the matching Auth user UUID; public appointment requests do not create or grant customer or staff login accounts.

## What is live after configuration

- Active service names, descriptions, duration and prices are read from `public.services`.
- Appointment requests are server-validated and inserted through `request_appointment`. Signed-in customers with an active customer profile keep account-linked appointments; otherwise, guest name/mobile details are stored separately from customer profiles. Migration `202612240003` persists request IDs for both paths in a private ledger, backfills existing guest request IDs, and returns the actual appointment status on retries without storing guest contact details in the ledger. The database serializes requests, checks salon hours, enforces per-mobile request limits and prevents salon-wide overlap.
- Owner/staff login uses Supabase Magic Links. The `/auth/callback` route exchanges the verified code for an SSR session, then checks the verified email and active staff profile before redirecting. Public appointment booking does not require customer registration or sign-in.
- Public appointment requests use the narrowly validated `request_appointment` database function. Signed-in customers use their verified session; guests and non-customer users use the public anon key. Guest contact details are stored separately from customer profiles and are visible only to salon staff through RLS. A database exclusion constraint prevents overlapping reserving appointments; rejected, cancelled and completed appointments do not reserve capacity.
- After a booking is saved, the browser opens a prefilled WhatsApp click-to-chat message for the salon. The customer must manually press Send; the website does not send WhatsApp messages automatically.
- A 10-digit Indian mobile number is required for a public booking so the salon can contact the customer; it is not used to authenticate.
- Customer feedback is submitted only against the signed-in customer’s completed appointment. Duplicate submissions are blocked by the database unique constraint; feedback remains private until staff approve it. Public average ratings include approved completed-appointment feedback only.
- Online booking enforces Wednesday through Monday, 6:00 AM–9:00 PM Asia/Kolkata, in the UI, API and database. Tuesdays are closed; the service must finish before closing.
- Service categories and prices are managed in the owner/admin dashboard. New prices require explicit approval before a service is publicly listed or bookable.
- Customers can submit custom service requests separately from appointment booking without signing in. Guest requests contain a name and mobile number, are visible to authorized salon staff only, and remain pending until an owner/admin reviews them and sets an approved price and duration; approval does not create or confirm an appointment. After saving, the site can open a prefilled WhatsApp message, but the customer must press Send.
- The admin page requires an authenticated `owner`, `admin`, or `receptionist` profile. It reads today’s appointments and paid invoices. Confirm/reject/cancel/reschedule/complete is checked by database role-guarded functions and written to `audit_logs`.
- No success message is shown for an appointment unless the API returns a saved appointment ID.

When Supabase URL/key or required migrations are absent, booking returns an unavailable response and account/dashboard pages show setup states without fictional customer or appointment records. Example service prices in the public menu are explicitly labelled illustrative until services load from Supabase.

## Not connected / not yet implemented

- No payment is taken online. WhatsApp is opened only through the official click-to-chat link after a successful save; the customer must manually press Send. The database stores appointment-specific contact consent; it does not mark WhatsApp or marketing consent.
- CRM search/segmentation, POS and billing creation, coupon redemption, loyalty rewards, customer feedback, complaints, automated follow-ups, reports, staff attendance management, and customer profile editing are later stages.
- Configure real salon contact details, service prices, barbers, hours, and image usage rights before launch. Visible contact details and brand testimonials remain illustrative website content.
