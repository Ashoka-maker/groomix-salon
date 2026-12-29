import { ArrowDownToLine, ArrowLeft, CalendarDays, CircleDollarSign, Clock3, UsersRound } from "lucide-react";
import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignOutButton } from "@/components/sign-out-button";
import { AppointmentActions } from "@/components/appointment-actions";
import { BrandLogo } from "@/components/brand-logo";
import { AdminManagement } from "@/components/admin-management";

export const dynamic = "force-dynamic";

function getHyderabadDayRange() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const start = new Date(`${today}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { today, start: start.toISOString(), end: end.toISOString() };
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(new Date(value));
}

function formatAppointmentDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(new Date(value));
}

function appointmentStatusLabel(status: string) {
  return status === "requested" ? "Pending" : status.replace("_", " ");
}

function formatInr(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(paise / 100);
}

const statusClass: Record<string, string> = {
  requested: "bg-[#f0ede5] text-[#786139]",
  confirmed: "bg-blue-50 text-blue-700",
  checked_in: "bg-indigo-50 text-indigo-700",
  in_service: "bg-purple-50 text-purple-700",
  completed: "bg-green-50 text-green-700",
  cancelled: "bg-red-50 text-red-700",
  rejected: "bg-red-50 text-red-700",
  no_show: "bg-gray-100 text-gray-600"
};

export default async function AdminDashboard() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return <SetupMessage />;

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return <SetupMessage message="Please sign in with a staff account to access the salon desk." />;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name, role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return <SetupMessage message="Your staff profile could not be verified. Check the Supabase migration and RLS configuration." />;
  if (!profile?.active || !["owner", "admin", "receptionist"].includes(profile.role)) {
    return <SetupMessage message="This account does not have salon staff access. Ask the owner to provision an owner, admin, or receptionist role." />;
  }

  const { today, start, end } = getHyderabadDayRange();
  const now = new Date().toISOString();
  const [appointmentsResult, revenueResult] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, status, starts_at, ends_at, customers(full_name, phone), guest_booking_contacts(full_name, phone), appointment_items(service_name, unit_price_paise)")
      .or(`status.eq.requested,and(starts_at.gte.${now},status.in.(confirmed,checked_in,in_service)),and(starts_at.gte.${start},starts_at.lt.${end})`)
      .order("starts_at", { ascending: true })
      .limit(200),
    supabase
      .from("invoices")
      .select("total_paise")
      .eq("status", "paid")
      .gte("issued_at", start)
      .lt("issued_at", end)
  ]);
  const appointments = appointmentsResult.data ?? [];
  const todayAppointments = appointments.filter((appointment) =>
    appointment.starts_at >= start && appointment.starts_at < end
  );
  const revenue = revenueResult.data?.reduce((total, invoice) => total + invoice.total_paise, 0);

  return <main className="min-h-screen min-w-0 bg-[#f3f1ec] text-[#191917]">
    <header className="flex items-center justify-between gap-3 border-b border-black/10 bg-white px-4 py-4 sm:px-10 sm:py-5">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4"><BrandLogo tone="light" className="h-[38px] w-[175px] sm:h-[44px] sm:w-[205px]" /><span className="hidden text-[9px] uppercase tracking-[.15em] text-[#88867f] md:inline">Live salon desk</span></div>
      <div className="flex shrink-0 items-center gap-3 sm:gap-5"><Link href="/" className="hidden min-h-11 items-center text-[10px] uppercase tracking-[.13em] text-[#77746c] md:inline-flex"><ArrowLeft size={13} className="mr-2 inline" /> Public site</Link><SignOutButton /></div>
    </header>
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0"><p className="eyebrow">{new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" }).format(new Date())} · India</p><h1 className="serif mt-3 break-words text-4xl sm:text-5xl">Good morning, {profile.full_name.split(" ")[0]}.</h1><p className="mt-2 text-sm text-[#79776f]">Live appointment and paid invoice records from your salon database.</p></div>
        <span className="border border-green-200 bg-green-50 px-3 py-2 text-[9px] uppercase tracking-widest text-green-800">Supabase connected · authenticated</span>
      </div>
      <section className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { title: "Today's paid revenue", value: revenueResult.error ? "Unavailable" : formatInr(revenue ?? 0), note: revenueResult.error ? "Invoice data could not be loaded" : "Paid invoices · INR", icon: CircleDollarSign },
          { title: "Today's appointments", value: appointmentsResult.error ? "Unavailable" : String(todayAppointments.length), note: appointmentsResult.error ? "Appointment data could not be loaded" : "Live records in Hyderabad time", icon: CalendarDays },
          { title: "Awaiting confirmation", value: appointmentsResult.error ? "—" : String(appointments.filter((appointment) => appointment.status === "requested").length), note: "Appointment requests", icon: UsersRound },
          { title: "Completed today", value: appointmentsResult.error ? "—" : String(todayAppointments.filter((appointment) => appointment.status === "completed").length), note: "Completion status", icon: Clock3 }
        ].map((card) => <article key={card.title} className="border border-black/10 bg-white p-5"><div className="flex items-center justify-between text-[10px] text-[#77746c]"><span>{card.title}</span><card.icon size={16} className="text-[#ab8c55]" /></div><p className="serif mt-5 text-3xl">{card.value}</p><p className="mt-1 text-[10px] text-[#77746c]">{card.note}</p></article>)}
      </section>
      <section className="mt-8 border border-black/10 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/10 p-5"><div><p className="eyebrow">Owner booking desk · {today}</p><h2 className="serif mt-2 text-2xl">Pending requests & upcoming appointments</h2></div><span className="text-[10px] text-[#77746c]">{appointmentsResult.error ? "Query failed" : `${appointments.length} live record${appointments.length === 1 ? "" : "s"}`}</span></div>
        {appointmentsResult.error ? <div role="alert" className="p-6 text-sm text-red-700">Appointments could not be loaded. Verify the migration is applied and the signed-in staff role has permission.</div>
          : <>
          <div className="space-y-3 p-4 lg:hidden">{appointments.map((appointment) => {
            const customer = Array.isArray(appointment.customers) ? appointment.customers[0] : appointment.customers;
            const guest = Array.isArray(appointment.guest_booking_contacts) ? appointment.guest_booking_contacts[0] : appointment.guest_booking_contacts;
            const items = appointment.appointment_items ?? [];
            return <article key={appointment.id} className="min-w-0 border border-black/10 bg-[#faf9f6] p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0"><p className="text-xs font-semibold">{formatAppointmentDateTime(appointment.starts_at)} – {formatTime(appointment.ends_at)}</p><p className="mt-2 break-words text-xs">{customer?.full_name ?? guest?.full_name ?? "Customer record unavailable"}</p><p className="mt-1 break-all text-[10px] text-[#79776f]">{customer?.phone || guest?.phone ? `+91 ${customer?.phone ?? guest?.phone}` : "No mobile number"}</p><p className="mt-2 break-words text-xs text-[#625f58]">{items.map((item) => item.service_name).join(", ") || "No service details"}</p></div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] ${statusClass[appointment.status] ?? "bg-gray-100"}`}>{appointmentStatusLabel(appointment.status)}</span>
              </div>
              <div className="mt-4 border-t border-black/5 pt-3"><AppointmentActions id={appointment.id} status={appointment.status} startsAt={appointment.starts_at} endsAt={appointment.ends_at} /></div>
            </article>;
          })}{appointments.length === 0 && <p className="px-2 py-10 text-center text-sm text-[#79776f]">No appointments are scheduled for this day.</p>}</div>
          <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[850px] text-left"><thead className="bg-[#f8f7f4] text-[9px] uppercase tracking-[.12em] text-[#89877f]"><tr>{["Appointment", "Customer", "Mobile", "Service", "Status", "Owner actions"].map((label) => <th className="px-4 py-3 font-medium" key={label}>{label}</th>)}</tr></thead><tbody>
            {appointments.map((appointment) => {
              const customer = Array.isArray(appointment.customers) ? appointment.customers[0] : appointment.customers;
              const guest = Array.isArray(appointment.guest_booking_contacts)
                ? appointment.guest_booking_contacts[0]
                : appointment.guest_booking_contacts;
              const items = appointment.appointment_items ?? [];
              return <tr key={appointment.id} className="border-t border-black/5 text-xs">
                <td className="whitespace-nowrap px-4 py-4 text-[#79776f]">{formatAppointmentDateTime(appointment.starts_at)} – {formatTime(appointment.ends_at)}</td>
                <td className="px-4 py-4 font-medium">{customer?.full_name ?? guest?.full_name ?? "Customer record unavailable"}</td>
                <td className="px-4 py-4 text-[#79776f]">{customer?.phone || guest?.phone ? `+91 ${customer?.phone ?? guest?.phone}` : "—"}</td>
                <td className="px-4 py-4">{items.map((item) => item.service_name).join(", ") || "—"}</td>
                <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[9px] ${statusClass[appointment.status] ?? "bg-gray-100"}`}>{appointmentStatusLabel(appointment.status)}</span></td>
                <td className="px-4 py-4"><AppointmentActions id={appointment.id} status={appointment.status} startsAt={appointment.starts_at} endsAt={appointment.ends_at} /></td>
              </tr>;
            })}
            {appointments.length === 0 && <tr><td colSpan={6} className="px-5 py-12 text-center text-sm text-[#79776f]">No appointments are scheduled for this day.</td></tr>}
          </tbody></table>
          </div>
          </>}
        <div className="border-t border-black/5 px-5 py-3 text-[9px] text-[#89877f]">Appointments are stored in Supabase. Status changes are checked by a database role-guarded function and written to the audit log.</div>
      </section>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-[10px] text-[#89877f]">
        <span>Signed in as {profile.full_name} · {profile.role}</span>
        <Link href="/admin/customers" className="underline underline-offset-2">Customer CRM is not part of this stage</Link>
      </div>
      <AdminManagement
        canManageServices={["owner", "admin"].includes(profile.role)}
        canReviewCustomRequests={profile.role === "owner"}
      />
    </div>
  </main>;
}

function SetupMessage({ message = "Add your Supabase project URL and anon or publishable key to .env.local, apply all required migrations, then restart the app." }: { message?: string }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#f3f1ec] p-6 text-[#191917]"><div className="max-w-lg border border-black/10 bg-white p-8 text-center"><p className="eyebrow">Salon desk · no sample data</p><h1 className="serif mt-3 text-3xl">Live dashboard unavailable.</h1><p className="mt-4 text-sm leading-6 text-[#79776f]">{message}</p><Link href="/admin/login" className="mt-6 inline-block border-b border-[#b99a61] pb-2 text-[10px] uppercase tracking-widest"><ArrowDownToLine size={12} className="mr-2 inline" /> Staff sign in</Link><p className="mt-5"><Link href="/" className="text-xs text-[#79776f] underline">Return to the public site</Link></p></div></main>;
}
