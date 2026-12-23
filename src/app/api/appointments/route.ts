import { z } from "zod";
import { NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isWithinSalonHours } from "@/lib/salon-hours";

const appointmentRequest = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.union([z.string().regex(/^[6-9][0-9]{9}$/), z.literal("")]).optional(),
  email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
  serviceSlug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  startsAt: z.string().datetime({ offset: true }),
  contactConsent: z.literal(true)
});

export async function GET() {
  const config = getSupabaseConfig();
  if (!config) {
    return NextResponse.json({ error: "Salon services are unavailable until Supabase is configured." }, { status: 503 });
  }
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase
    .from("services")
    .select("name, slug, description, price_paise, duration_minutes, category")
    .eq("active", true)
    .eq("price_approved", true)
    .gt("price_paise", 0)
    .order("display_order");

  if (error) {
    console.error("Could not load active salon services:", error.code, error.message);
    return NextResponse.json({ error: "Salon services could not be loaded." }, { status: 503 });
  }
  return NextResponse.json({ services: data });
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = appointmentRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check your details and try again." }, { status: 400 });
  }

  const config = getSupabaseConfig();
  if (!config) {
    return NextResponse.json({ error: "Online booking is unavailable until Supabase is configured. Please call the salon." }, { status: 503 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Online booking is unavailable until Supabase is configured." }, { status: 503 });
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Sign in with your customer account before requesting an appointment." }, { status: 401 });
  }
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify appointment customer access:", profileError.code, profileError.message);
    return NextResponse.json({ error: "Your customer account could not be verified. Please try again." }, { status: 503 });
  }
  if (!profile?.active || profile.role !== "customer") {
    return NextResponse.json({ error: "Only an active customer account can request an appointment." }, { status: 403 });
  }
  if (!user.email || !user.email_confirmed_at) {
    return NextResponse.json({ error: "Verify your email address before requesting an appointment." }, { status: 403 });
  }
  if (parsed.data.email && parsed.data.email.toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json({ error: "Use the verified email address on your signed-in customer account." }, { status: 400 });
  }
  const contactPhone = parsed.data.phone || null;
  const contactEmail = user.email.trim().toLowerCase();
  const startsAt = new Date(parsed.data.startsAt);
  if (startsAt <= new Date()) {
    return NextResponse.json({ error: "Choose an appointment time in the future." }, { status: 400 });
  }
  const { data: service, error: serviceError } = await supabase
    .from("services")
    .select("duration_minutes")
    .eq("slug", parsed.data.serviceSlug)
    .eq("active", true)
    .eq("price_approved", true)
    .gt("price_paise", 0)
    .maybeSingle();
  if (serviceError) {
    console.error("Could not validate booking service:", serviceError.code, serviceError.message);
    return NextResponse.json({ error: "The service menu could not be verified. Please try again." }, { status: 503 });
  }
  if (!service) {
    return NextResponse.json({ error: "This service is unavailable or its price is awaiting salon approval." }, { status: 400 });
  }
  if (!isWithinSalonHours(startsAt, service.duration_minutes)) {
    return NextResponse.json({ error: "Choose Wednesday to Monday, between 6:00 AM and 9:00 PM India time. Tuesday is closed; the service must finish by 9:00 PM." }, { status: 400 });
  }
  const { data, error } = await supabase.rpc("request_appointment", {
    p_full_name: parsed.data.fullName,
    p_phone: contactPhone,
    p_email: contactEmail,
    p_service_slug: parsed.data.serviceSlug,
    p_starts_at: startsAt.toISOString(),
    p_contact_consent: parsed.data.contactConsent
  });

  if (error) {
    console.error("Appointment request failed:", error.code, error.message);
    const unavailable = error.code === "23P01";
    const forbidden = error.code === "42501";
    const invalid = error.code === "22023";
    const schemaMissing = error.code === "PGRST202" || error.code === "42883" || error.code === "PGRST205";
    return NextResponse.json(
      { error: unavailable
        ? "That time is unavailable or this contact already has an overlapping request. Please choose another time."
        : forbidden
          ? "This account cannot make that booking. Sign in with an active customer account."
        : invalid
          ? error.message
        : schemaMissing
          ? "Online booking is not ready. Apply the required Supabase migrations and try again."
          : "We couldn't place that request. Please try another time or call the salon." },
      { status: unavailable ? 409 : forbidden ? 403 : schemaMissing ? 503 : 400 }
    );
  }
  return NextResponse.json({
    appointmentId: data,
    status: "requested",
    message: "Your appointment request is with the salon to confirm."
  }, { status: 201 });
}
