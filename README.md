# GROOMIX — Men's Grooming Salon

A single-location men's grooming salon website in Hyderabad, India. GROOMIX's tagline is “Look Sharp. Feel Confident.” The public menu and booking request use Supabase when configured. Customer and staff access use email OTP, customer appointment history, a staff-only live appointments page, and database-guarded appointment status changes are implemented. Phone is optional contact information only. Payment, WhatsApp, billing/POS, CRM search and reports are not enabled.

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
- `NEXT_PUBLIC_SITE_URL`: the assigned `https://<project>.vercel.app` site URL. This is included as a deployment reference; the current email OTP token flow does not read it at runtime.

Only the Supabase URL and public anon/publishable key belong in `NEXT_PUBLIC_*`. Never configure or expose the Supabase `service_role` key in the browser or a `NEXT_PUBLIC_*` variable. The `.env.local` file is ignored by git and must not be uploaded as a deployment artifact.

After Vercel assigns the production URL, add it as the Supabase Authentication Site URL and add the production URL (plus any required preview URLs) to Authentication → URL Configuration → Redirect URLs. Use the same HTTPS origin in `NEXT_PUBLIC_SITE_URL`. Keep the local development URL allowed for local testing. Verify email OTP delivery, booking insertion, and protected customer/staff routes on the deployed preview before announcing a launch.

## Supabase setup required

This repository has **not** been tested against your Supabase project. Live features stay unavailable until the following are completed:

1. Create a Supabase project and open **Project Settings → API**.
2. Set `NEXT_PUBLIC_SUPABASE_URL` to the project URL and either `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the anon/publishable key in `.env.local`. The application accepts either name. These are designed for browser use; Row Level Security remains the access boundary. Do not add a service-role key.
3. Apply only migrations that have not already been applied, in order:
   - `supabase/migrations/202612110001_initial_schema.sql`
   - `supabase/migrations/202612110002_auth_booking_admin.sql`
   - `supabase/migrations/202612110003_email_otp_auth.sql`

   If migrations 0001 and 0002 have already been applied, apply only migration 0003. It is forward-only and must not be used to rerun or replace an applied migration. It links customer profiles after verified email, makes customer phone optional, updates appointment booking for email/optional phone, and will stop if existing customer/profile emails conflict. Resolve such collisions deliberately before retrying. Review and test in a staging project first.
4. Apply `supabase/migrations/202612120001_hours_services_feedback.sql` after the existing migrations. It enforces Wednesday–Monday, 6:00 AM–9:00 PM India-time booking in the database, adds service categories and owner price approval, and enables private customer feedback, moderation, review display and cancellation. The migration marks existing service prices unapproved. Sign in as owner/admin, review the service menu, update prices, explicitly approve them and activate services before online booking is available.
5. In **Authentication → Providers**, enable Email sign-in and configure the email provider. Set the email OTP template to include `{{ .Token }}` so the email contains a one-time code (not only a magic link). Configure the local and production Site URL/redirect allow-list in **Authentication → URL Configuration**. No phone/SMS provider or Twilio configuration is used.
6. Add active barber rows in `public.staff`. Public appointment requests are assigned to an available active barber and return a conflict if none is available. The database prevents overlapping appointments for a barber.
7. To provision the first owner, register and verify their email through `/register`, then run this trusted-owner SQL in the Supabase SQL Editor using that user’s auth UUID:

   ```sql
   update public.profiles
   set role = 'owner', active = true
   where id = 'AUTH_USER_UUID';
   ```

   Find the verified UUID in **Authentication → Users**. Use owner-controlled, trusted provisioning for all staff roles; public registration can only create customer accounts.
8. Restart the Next.js server after setting `.env.local`. Try `/register` and `/login` with an email address on a staging project. Then confirm a test appointment appears in Supabase, sign in at `/admin/login` with the provisioned staff email, approve services, and test appointment cancel/confirm/complete and feedback moderation on staging.

Existing phone-only Auth users must have a confirmed email identity before they can use the new email OTP flow. Confirm staff emails and provision each trusted staff role by the matching Auth user UUID; public registration cannot grant staff access.

## What is live after configuration

- Active service names, descriptions, duration and prices are read from `public.services`.
- Appointment requests are server-validated and inserted through `request_appointment`. Customer contact details and the requested service snapshot are saved with the appointment. The database serializes requests, checks salon hours, enforces per-customer request limits and prevents barber overlap.
- Customer registration, customer login, and owner/staff login use Supabase Email OTP and verify the submitted code with Supabase Auth. Role checks allow customer accounts on `/customer` and owner/admin/receptionist accounts on `/admin`. Customer account pages only read the signed-in customer’s own record and appointments.
- Phone numbers are optional salon contact details and are not used to authenticate.
- Customer feedback is submitted only against the signed-in customer’s completed appointment. Duplicate submissions are blocked by the database unique constraint; feedback remains private until staff approve it. Public average ratings include approved completed-appointment feedback only.
- Online booking enforces Wednesday through Monday, 6:00 AM–9:00 PM Asia/Kolkata, in the UI, API and database. Tuesdays are closed; the service must finish before closing.
- Service categories and prices are managed in the owner/admin dashboard. New prices require explicit approval before a service is publicly listed or bookable.
- The admin page requires an authenticated `owner`, `admin`, or `receptionist` profile. It reads today’s appointments and paid invoices. Confirm/cancel/complete is checked by a database role-guarded function and written to `audit_logs`.
- No success message is shown for an appointment unless the API returns a saved appointment ID.

When Supabase URL/key or required migrations are absent, booking returns an unavailable response and account/dashboard pages show setup states without fictional customer or appointment records. Example service prices in the public menu are explicitly labelled illustrative until services load from Supabase.

## Not connected / not yet implemented

- Razorpay and WhatsApp are intentionally not configured or called. No payment is taken and no outbound message is sent. The database stores appointment-specific contact consent; it does not mark WhatsApp consent or marketing opt-in.
- CRM search/segmentation, POS and billing creation, coupon redemption, loyalty rewards, customer feedback, complaints, automated follow-ups, reports, staff attendance management, and customer profile editing are later stages.
- Configure real salon contact details, service prices, barbers, hours, and image usage rights before launch. Visible contact details and brand testimonials remain illustrative website content.
