import { z } from "zod";
import { NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { isWithinSalonHours } from "@/lib/salon-hours";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const appointmentRequest = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().regex(/^[6-9][0-9]{9}$/),
  serviceSlug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  startsAt: z.string().datetime({ offset: true }),
  contactConsent: z.literal(true),
  requestId: z.string().uuid()
});

const appointmentStatuses = new Set([
  "requested",
  "confirmed",
  "checked_in",
  "in_service",
  "completed",
  "cancelled",
  "rejected",
  "no_show"
]);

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

  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const startsAt = new Date(parsed.data.startsAt);
  if (startsAt <= new Date()) {
    return NextResponse.json({ error: "Choose an appointment time in the future." }, { status: 400 });
  }
  const { data: service, error: serviceError } = await supabase
    .from("services")
    .select("name, duration_minutes, price_paise")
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
  const rpcArgs = {
    p_full_name: parsed.data.fullName,
    p_phone: parsed.data.phone,
    p_email: null,
    p_service_slug: parsed.data.serviceSlug,
    p_starts_at: startsAt.toISOString(),
    p_contact_consent: parsed.data.contactConsent,
    p_request_id: parsed.data.requestId
  };
  let data: string | null;
  let error: { code: string; message: string } | null;
  const serverSupabase = await createSupabaseServerClient();
  if (serverSupabase) {
    const { data: { user }, error: authError } = await serverSupabase.auth.getUser();
    if (authError) {
      console.error("Could not verify the optional booking session:", authError.message);
      return NextResponse.json({ error: "Your sign-in session could not be verified. Refresh the page or continue in a private window." }, { status: 503 });
    }

    if (user?.email_confirmed_at) {
      const { data: profile, error: profileError } = await serverSupabase
        .from("profiles")
        .select("role, active")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) {
        console.error("Could not verify the optional booking profile:", profileError.code, profileError.message);
        return NextResponse.json({ error: "Your account could not be verified for booking. Please try again." }, { status: 503 });
      }
      if (profile?.active && profile.role === "customer") {
        ({ data, error } = await serverSupabase.rpc("request_appointment", rpcArgs));
      } else {
        ({ data, error } = await supabase.rpc("request_appointment", rpcArgs));
      }
    } else {
      ({ data, error } = await supabase.rpc("request_appointment", rpcArgs));
    }
  } else {
    ({ data, error } = await supabase.rpc("request_appointment", rpcArgs));
  }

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
          ? "This booking request could not be authorized. Please try again or contact the salon."
        : invalid
          ? error.message
        : schemaMissing
          ? "Online booking is not ready. Apply the required Supabase migrations and try again."
          : "We couldn't place that request. Please try another time or call the salon." },
      { status: unavailable ? 409 : forbidden ? 403 : schemaMissing ? 503 : 400 }
    );
  }
  if (!data) {
    console.error("Appointment request returned no appointment reference.");
    return NextResponse.json({ error: "The salon did not return a saved appointment reference. Please contact the salon before retrying." }, { status: 500 });
  }
  const { data: bookingStatus, error: statusError } = await supabase.rpc("get_appointment_request_status", {
    p_request_id: parsed.data.requestId,
    p_appointment_id: data
  });
  if (statusError) {
    console.error("Could not load the current appointment request status:", statusError.code, statusError.message);
    return NextResponse.json({
      error: `Your booking was saved with reference ${data}, but its current status could not be verified. Retry the same request; it will not create a duplicate.`
    }, { status: 503 });
  }
  if (typeof bookingStatus !== "string" || !appointmentStatuses.has(bookingStatus)) {
    console.error("Appointment request status RPC returned an unexpected value.");
    return NextResponse.json({
      error: `Your booking was saved with reference ${data}, but its current status could not be verified. Retry the same request; it will not create a duplicate.`
    }, { status: 503 });
  }

  const message = bookingStatus === "requested"
    ? "Your appointment request is saved and waiting for salon confirmation."
    : `This booking reference already exists. Its current status is ${bookingStatus.replace("_", " ")}.`;
  return NextResponse.json({
    appointmentId: data,
    status: bookingStatus,
    message,
    booking: {
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      serviceName: service.name,
      pricePaise: service.price_paise,
      startsAt: startsAt.toISOString()
    }
  }, { status: 201 });
}
