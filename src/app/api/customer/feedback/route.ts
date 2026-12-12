import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const feedbackSchema = z.object({
  appointmentId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comments: z.string().trim().min(3).max(2000),
  staffComments: z.string().trim().max(1000).optional().default(""),
  hygieneComments: z.string().trim().max(1000).optional().default("")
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
  const parsed = feedbackSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Add a 1–5 star rating and a short comment." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Feedback is unavailable until Supabase is configured." }, { status: 503 });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to leave feedback." }, { status: 401 });

  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id")
    .eq("profile_id", user.id)
    .maybeSingle();
  if (customerError) {
    console.error("Could not find feedback customer profile:", customerError.code, customerError.message);
    return NextResponse.json({ error: "Your customer profile could not be verified." }, { status: 503 });
  }
  if (!customer) return NextResponse.json({ error: "Your customer profile is not available." }, { status: 403 });

  const { error } = await supabase.from("feedback").insert({
    appointment_id: parsed.data.appointmentId,
    customer_id: customer.id,
    rating: parsed.data.rating,
    comments: parsed.data.comments,
    staff_comments: parsed.data.staffComments || null,
    hygiene_comments: parsed.data.hygieneComments || null,
    private: true
  });
  if (error) {
    console.error("Customer feedback submission failed:", error.code, error.message);
    if (error.code === "23505") return NextResponse.json({ error: "Feedback has already been submitted for this appointment." }, { status: 409 });
    if (error.code === "42501") return NextResponse.json({ error: "Feedback is only available for your own completed appointments." }, { status: 403 });
    return NextResponse.json({ error: "Feedback could not be saved. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ success: true }, { status: 201 });
}
