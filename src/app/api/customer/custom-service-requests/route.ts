import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  serviceName: z.string().trim().min(2).max(120),
  requirements: z.string().trim().min(10).max(2000),
  contactName: z.string().trim().min(2).max(120),
  contactPhone: z.string().regex(/^[6-9][0-9]{9}$/)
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

  const config = getSupabaseConfig();
  if (!config) {
    return NextResponse.json({ error: "Custom service requests are unavailable until Supabase is configured." }, { status: 503 });
  }

  const guestClient = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  let submissionClient = guestClient;
  let customerId: string | null = null;
  let contactEmail: string | null = null;

  try {
    const serverSupabase = await createSupabaseServerClient();
    if (serverSupabase) {
      const { data: { user }, error: authError } = await serverSupabase.auth.getUser();
      if (authError) {
        console.warn("Optional custom request session is invalid; continuing as a guest.");
      } else if (user?.email && user.email_confirmed_at) {
        const { data: profile, error: profileError } = await serverSupabase
          .from("profiles")
          .select("role, active")
          .eq("id", user.id)
          .maybeSingle();
        if (profileError) {
          console.warn("Could not verify optional custom request customer; continuing as a guest:", profileError.code);
        } else if (profile?.active && profile.role === "customer") {
          submissionClient = serverSupabase;
          customerId = user.id;
          contactEmail = user.email.trim().toLowerCase();
        }
      }
    }
  } catch (error) {
    console.warn(
      "Could not inspect optional custom request session; continuing as a guest.",
      error instanceof Error ? error.name : "Unknown session error"
    );
  }

  let requestId = "";
  let saveError: { code: string; message: string } | null = null;
  if (customerId) {
    const { data, error } = await submissionClient
      .from("custom_service_requests")
      .insert({
        customer_id: customerId,
        service_name: parsed.data.serviceName,
        requirements: parsed.data.requirements,
        contact_name: parsed.data.contactName,
        contact_phone: parsed.data.contactPhone,
        contact_email: contactEmail
      })
      .select("id")
      .single();
    saveError = error;
    if (data) requestId = data.id;
  } else {
    const guestRequestId = randomUUID();
    const { error } = await guestClient
      .from("custom_service_requests")
      .insert({
        id: guestRequestId,
        service_name: parsed.data.serviceName,
        requirements: parsed.data.requirements,
        contact_name: parsed.data.contactName,
        contact_phone: parsed.data.contactPhone
      });
    saveError = error;
    if (!error) requestId = guestRequestId;
  }

  if (saveError) {
    console.error("Could not save custom service request:", saveError.code, saveError.message);
    const missingSchema = saveError.code === "PGRST205" || saveError.code === "42P01";
    return NextResponse.json(
      { error: missingSchema
        ? "Custom service requests are not ready yet. Apply the latest Supabase migration and try again."
        : "Your custom service request could not be saved. Please try again." },
      { status: missingSchema || saveError.code === "42501" ? 503 : 400 }
    );
  }
  if (!requestId) {
    console.error("Custom service request insert completed without returning or assigning a request reference.");
    return NextResponse.json({ error: "The request could not be verified as saved. Please contact the salon before retrying." }, { status: 503 });
  }

  return NextResponse.json({
    requestId,
    status: "pending",
    message: "Your request has been sent to the salon owner for review. No appointment has been booked."
  }, { status: 201 });
}
