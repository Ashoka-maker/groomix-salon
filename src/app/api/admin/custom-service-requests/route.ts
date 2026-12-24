import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const reviewSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["approved", "rejected"]),
  priceRupees: z.number().finite().min(1).max(100000).refine((value) => Number.isInteger(value * 100)).optional(),
  durationMinutes: z.number().int().min(5).max(240).optional()
}).superRefine((value, context) => {
  if (value.status === "approved" && (value.priceRupees === undefined || value.durationMinutes === undefined)) {
    context.addIssue({ code: "custom", message: "Enter the owner-approved price and duration." });
  }
});

async function getManager() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, userId: null, error: "Supabase is not configured.", status: 503 } as const;
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user || !user.email_confirmed_at) {
    return { supabase: null, userId: null, error: "Sign in with a verified owner or admin account.", status: 401 } as const;
  }
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify custom request manager:", profileError.code, profileError.message);
    return { supabase: null, userId: null, error: "Your staff permissions could not be verified.", status: 503 } as const;
  }
  if (!profile?.active || profile.role !== "owner") {
    return { supabase: null, userId: null, error: "Only the active salon owner can review custom service requests.", status: 403 } as const;
  }
  return { supabase, userId: user.id, error: null, status: 200 } as const;
}

export async function GET() {
  const access = await getManager();
  if (!access.supabase) return NextResponse.json({ error: access.error }, { status: access.status });
  const { data, error } = await access.supabase
    .from("custom_service_requests")
    .select("id, customer_id, service_name, requirements, contact_name, contact_phone, contact_email, status, approved_price_paise, approved_duration_minutes, created_at, reviewed_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("Could not load custom service requests:", error.code, error.message);
    return NextResponse.json({ error: "Custom service requests could not be loaded. Apply the latest Supabase migration if it has not been applied." }, { status: 503 });
  }
  return NextResponse.json({ requests: data });
}

export async function PATCH(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Enter a positive approved price and a valid duration to approve the request." }, { status: 400 });

  const access = await getManager();
  if (!access.supabase || !access.userId) return NextResponse.json({ error: access.error }, { status: access.status });
  const { data, error } = await access.supabase
    .from("custom_service_requests")
    .update({
      status: parsed.data.status,
      approved_price_paise: parsed.data.status === "approved" ? Math.round((parsed.data.priceRupees ?? 0) * 100) : null,
      approved_duration_minutes: parsed.data.status === "approved" ? parsed.data.durationMinutes ?? null : null,
      reviewed_by: access.userId,
      reviewed_at: new Date().toISOString()
    })
    .eq("id", parsed.data.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not review custom service request:", error.code, error.message);
    return NextResponse.json({ error: "The custom request review could not be saved." }, { status: 400 });
  }
  if (!data) return NextResponse.json({ error: "This request was already reviewed or could not be found." }, { status: 409 });
  return NextResponse.json({ success: true });
}
