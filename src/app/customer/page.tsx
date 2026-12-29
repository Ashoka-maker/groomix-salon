import { ArrowLeft, CalendarDays, Gift } from "lucide-react";
import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignOutButton } from "@/components/sign-out-button";
import { BrandLogo } from "@/components/brand-logo";
import { CancelAppointmentButton, CustomerFeedbackForm } from "@/components/customer-appointment-controls";

export const dynamic = "force-dynamic";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatInr(paise: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
}

function appointmentStatusLabel(status: string) {
  const labels: Record<string, string> = {
    requested: "Pending owner confirmation",
    confirmed: "Confirmed",
    rejected: "Rejected",
    cancelled: "Cancelled",
    completed: "Completed",
    checked_in: "Checked in",
    in_service: "In service",
    no_show: "No-show"
  };
  return labels[status] ?? status.replace("_", " ");
}

export default async function CustomerDashboard() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return <AccountUnavailable />;
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return <AccountUnavailable message="Sign in with your verified email address to access your customer account." />;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name, role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return <AccountUnavailable message="Your account could not be loaded. Please try again later." />;
  if (!profile?.active || profile.role !== "customer") {
    return <AccountUnavailable message="This is not a customer account. Use the salon team sign-in if you are staff." />;
  }

  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id, full_name, email, phone, loyalty_balance")
    .eq("profile_id", user.id)
    .maybeSingle();
  if (customerError) return <AccountUnavailable message="Your customer record could not be loaded. Contact the salon." />;

  const { data: offers, error: offersError } = customer
    ? await supabase
      .from("coupons")
      .select("code, description, reward_type, reward_value, minimum_bill_paise, expires_at")
      .eq("active", true)
      .lte("starts_at", new Date().toISOString())
      .order("expires_at", { ascending: true })
      .limit(10)
    : { data: [], error: null };

  const { data: appointments, error: appointmentsError } = customer
    ? await supabase
      .from("appointments")
      .select("id, status, starts_at, appointment_items(service_name, unit_price_paise)")
      .eq("customer_id", customer.id)
      .order("starts_at", { ascending: false })
      .limit(30)
    : { data: [], error: null };
  const upcoming = (appointments ?? []).filter((appointment) =>
    new Date(appointment.starts_at).getTime() >= Date.now() &&
    !["cancelled", "rejected", "completed", "no_show"].includes(appointment.status)
  ).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const appointmentIds = (appointments ?? []).map((appointment) => appointment.id);
  const { data: submittedFeedback, error: feedbackError } = customer && appointmentIds.length
    ? await supabase
      .from("feedback")
      .select("appointment_id")
      .eq("customer_id", customer.id)
      .in("appointment_id", appointmentIds)
    : { data: [], error: null };
  const feedbackAppointmentIds = new Set((submittedFeedback ?? []).map((item) => item.appointment_id));

  return <main className="min-h-screen min-w-0 bg-[#f3f1ec] text-[#191917]">
    <header className="flex items-center justify-between gap-3 border-b border-black/10 bg-white px-4 py-4 sm:px-10 sm:py-5"><BrandLogo tone="light" className="h-[38px] w-[175px] sm:h-[44px] sm:w-[205px]" /><div className="flex shrink-0 items-center gap-3 sm:gap-5"><Link href="/" className="hidden min-h-11 items-center text-[10px] uppercase tracking-[.13em] text-[#77746c] sm:inline-flex"><ArrowLeft size={13} className="mr-2 inline" /> Home</Link><SignOutButton /></div></header>
    <div className="mx-auto max-w-[1050px] px-5 py-10 sm:px-10">
      <div className="mb-7 border border-green-200 bg-green-50 px-4 py-3 text-[11px] leading-5 text-green-800"><strong>LIVE CUSTOMER ACCOUNT</strong> — Your profile and appointments are read from Supabase. Payments and loyalty rewards are not enabled.</div>
      <p className="eyebrow">Good to have you back</p><h1 className="serif mt-3 break-words text-4xl sm:text-5xl">Hello, {(customer?.full_name ?? profile.full_name).split(" ")[0]}.</h1><p className="mt-2 break-all text-sm text-[#79776f]">Signed in as {user.email}. {customer?.phone ? `Contact number: +91 ${customer.phone}.` : "Add a contact number when booking if you prefer phone contact."}</p>
      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        <article className="min-w-0 bg-[#171715] p-5 text-white sm:col-span-2 sm:p-6"><p className="eyebrow">Next appointment</p>{appointmentsError ? <p role="alert" className="mt-4 text-sm text-red-200">Appointment history could not be loaded. Refresh and try again.</p> : upcoming[0] ? <div className="mt-4 flex min-w-0 flex-wrap items-end justify-between gap-5"><div className="min-w-0"><h2 className="serif break-words text-2xl sm:text-3xl">{upcoming[0].appointment_items.map((item) => item.service_name).join(", ") || "Salon appointment"}</h2><p className="mt-3 text-xs text-white/60"><CalendarDays size={13} className="mr-2 inline" /> {formatDate(upcoming[0].starts_at)}</p></div><span className="max-w-full break-words border border-[#c6a66a]/50 px-3 py-2 text-[9px] uppercase tracking-widest text-[#d3b77f]">{appointmentStatusLabel(upcoming[0].status)}</span></div> : <p className="mt-4 text-sm text-white/60">No upcoming appointments. Find your next chair when you&apos;re ready.</p>}</article>
        <article className="border border-black/10 bg-white p-6"><Gift className="text-[#ab8c55]" size={17} /><p className="serif mt-4 text-4xl">{customer?.loyalty_balance ?? "—"}</p><p className="mt-1 text-[10px] text-[#79776f]">Current loyalty balance</p><p className="mt-4 text-[9px] leading-4 text-[#89877f]">Points can be redeemed when loyalty rewards are enabled by the salon.</p></article>
      </section>
      <section className="mt-7 border border-black/10 bg-white">
        <div className="border-b border-black/10 p-5"><p className="eyebrow">Salon offers</p><h2 className="serif mt-2 text-2xl">A little something for your next visit</h2></div>
        {offersError ? <p role="alert" className="p-5 text-xs text-red-700">Current offers could not be loaded.</p>
          : offers?.length ? <div className="grid gap-3 p-5 sm:grid-cols-2">{offers.map((offer) => <article key={offer.code} className="border border-[#c9a96e]/35 bg-[#faf9f6] p-4"><p className="text-[9px] uppercase tracking-widest text-[#987844]">{offer.code}</p><p className="serif mt-2 text-xl">{offer.description || "Salon offer"}</p><p className="mt-2 text-[10px] text-[#77746c]">{offer.reward_type === "percentage" ? `${offer.reward_value}% off` : offer.reward_type === "fixed" ? `₹${offer.reward_value} off` : "Eligible service reward"}{offer.minimum_bill_paise ? ` · Minimum bill ₹${Math.round(offer.minimum_bill_paise / 100)}` : ""}{offer.expires_at ? ` · Expires ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(offer.expires_at))}` : ""}</p><p className="mt-2 text-[9px] text-[#89877f]">Ask the salon to confirm eligibility. Online redemption is not enabled.</p></article>)}</div>
          : <p className="p-5 text-xs text-[#77746c]">No active offers are available right now. Check back before your next visit.</p>}
      </section>
      <section className="mt-7 border border-black/10 bg-white"><div className="border-b border-black/10 p-5"><p className="eyebrow">Your visit history</p><h2 className="serif mt-2 text-2xl">Appointments</h2></div>
        {appointmentsError ? <div role="alert" className="p-6 text-sm text-red-700">Appointment history could not be loaded. Please refresh the page.</div>
          : appointments?.length ? <div className="divide-y divide-black/5">{appointments.map((appointment) => {
            const items = appointment.appointment_items ?? [];
            const total = items.reduce((sum, item) => sum + item.unit_price_paise, 0);
            const isUpcoming = new Date(appointment.starts_at).getTime() > Date.now();
            const canCancel = isUpcoming && ["requested", "confirmed"].includes(appointment.status);
            return <div key={appointment.id} className="flex min-w-0 flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-5"><div className="min-w-0 flex-1"><p className="break-words text-xs font-medium">{items.map((item) => item.service_name).join(", ") || "Salon appointment"}</p><p className="mt-1 text-[10px] text-[#89877f]">{formatDate(appointment.starts_at)}</p>{appointment.status === "completed" && (feedbackError ? <p className="mt-2 text-[9px] text-red-700">Feedback status is unavailable; reload before submitting.</p> : feedbackAppointmentIds.has(appointment.id) ? <p className="mt-2 text-[9px] text-green-700">Feedback received · private to the salon</p> : <CustomerFeedbackForm appointmentId={appointment.id} />)}</div><div className="flex max-w-full items-center gap-3 sm:gap-4"><div className="text-right"><p className="text-xs">{formatInr(total)}</p><p className="mt-1 max-w-32 break-words text-[9px] text-[#987844]">{appointmentStatusLabel(appointment.status)}</p></div>{canCancel && <CancelAppointmentButton appointmentId={appointment.id} />}</div></div>;
          })}</div> : <p className="px-5 py-12 text-center text-sm text-[#79776f]">No appointments are linked to your account yet.</p>}
      </section>
      {!customer && <p className="mt-5 text-center text-xs text-[#79776f]">Your verified email does not yet have a salon customer record. Contact the salon to link your previous visits.</p>}
    </div>
  </main>;
}

function AccountUnavailable({ message = "Supabase is not configured. Add your project URL and anon or publishable key to .env.local, apply the migrations, then restart the app." }: { message?: string }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#f3f1ec] p-6 text-[#191917]"><div className="max-w-lg border border-black/10 bg-white p-8 text-center"><p className="eyebrow">Customer account · no sample data</p><h1 className="serif mt-3 text-3xl">Account unavailable.</h1><p className="mt-4 text-sm leading-6 text-[#79776f]">{message}</p><Link href="/login" className="mt-6 inline-block border-b border-[#b99a61] pb-2 text-[10px] uppercase tracking-widest">Customer sign in</Link><p className="mt-5"><Link href="/" className="text-xs text-[#79776f] underline">Return to the public site</Link></p></div></main>;
}
