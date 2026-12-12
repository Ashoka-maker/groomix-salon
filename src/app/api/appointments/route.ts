import { z } from "zod";
import { NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const appointmentRequest = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.union([z.string().regex(/^[6-9][0-9]{9}$/), z.literal("")]).optional(),
  email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
  serviceSlug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  startsAt: z.string().datetime({ offset: true }),
  contactConsent: z.literal(true)
}).refine((value) => Boolean(value.phone || value.email), {
  message: "Provide at least one contact method."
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
    .select("name, slug, description, price_paise, duration_minutes")
    .eq("active", true)
    .order("display_order");

  if (error) {
    console.error("Could not load active salon services:", error.code, error.message);
    return NextResponse.json({ error: "Salon services could not be loaded." }, { status: 503 });
  }
  return NextResponse.json({ services: data });
}

export async function POST(request: Request) {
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
  const contactPhone = parsed.data.phone || null;
  const contactEmail = parsed.data.email?.trim().toLowerCase() || null;
  const { data, error } = await supabase.rpc("request_appointment", {
    p_full_name: parsed.data.fullName,
    p_phone: contactPhone,
    p_email: contactEmail,
    p_service_slug: parsed.data.serviceSlug,
    p_starts_at: parsed.data.startsAt,
    p_contact_consent: parsed.data.contactConsent
  });

  if (error) {
    console.error("Appointment request failed:", error.code, error.message);
    const unavailable = error.code === "23P01";
    const forbidden = error.code === "42501";
    const schemaMissing = error.code === "PGRST202" || error.code === "42883" || error.code === "PGRST205";
    return NextResponse.json(
      { error: unavailable
        ? "That time is unavailable or this contact already has an overlapping request. Please choose another time."
        : forbidden
          ? "This account cannot make that booking. Sign in with an active customer account or book as a guest."
        : schemaMissing
          ? "Online booking is not ready. Apply the required Supabase migrations and try again."
          : "We couldn't place that request. Please try another time or call the salon." },
      { status: unavailable ? 409 : forbidden ? 403 : schemaMissing ? 503 : 400 }
    );
  }
  return NextResponse.json({ appointmentId: data, message: "Your appointment request is with the salon to confirm." }, { status: 201 });
}
