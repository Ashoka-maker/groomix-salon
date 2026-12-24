import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  serviceName: z.string().trim().min(2).max(120),
  requirements: z.string().trim().min(10).max(2000),
  contactName: z.string().trim().min(2).max(120),
  contactPhone: z.union([z.string().regex(/^[6-9][0-9]{9}$/), z.literal("")])
});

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
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the service name, at least 10 characters of requirements, and valid contact details." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Custom service requests are unavailable until Supabase is configured." }, { status: 503 });
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Sign in with your customer account before requesting a custom service." }, { status: 401 });
  }
  if (!user.email || !user.email_confirmed_at) {
    return NextResponse.json({ error: "Verify your email address before sending a custom service request." }, { status: 403 });
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify custom service customer:", profileError.code, profileError.message);
    return NextResponse.json({ error: "Your customer account could not be verified. Please try again." }, { status: 503 });
  }
  if (!profile?.active || profile.role !== "customer") {
    return NextResponse.json({ error: "Only an active customer account can request a custom service." }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("custom_service_requests")
    .insert({
      customer_id: user.id,
      service_name: parsed.data.serviceName,
      requirements: parsed.data.requirements,
      contact_name: parsed.data.contactName,
      contact_phone: parsed.data.contactPhone || null,
      contact_email: user.email.trim().toLowerCase()
    })
    .select("id")
    .single();

  if (error) {
    console.error("Could not save custom service request:", error.code, error.message);
    const missingSchema = error.code === "PGRST205" || error.code === "42P01";
    return NextResponse.json(
      { error: missingSchema
        ? "Custom service requests are not ready yet. Apply the latest Supabase migration and try again."
        : "Your custom service request could not be saved. Please try again." },
      { status: missingSchema ? 503 : 400 }
    );
  }

  return NextResponse.json({
    requestId: data.id,
    status: "pending",
    message: "Your request has been sent to the salon owner for review. No appointment has been booked."
  }, { status: 201 });
}
