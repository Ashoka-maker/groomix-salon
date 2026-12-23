import { z } from "zod";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  action: z.literal("status"),
  status: z.enum(["confirmed", "rejected", "cancelled", "completed"])
}).or(z.object({
  action: z.literal("reschedule"),
  startsAt: z.string().datetime({ offset: true })
}));

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid appointment id." }, { status: 400 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Unsupported appointment status." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Appointment management is unavailable until Supabase is configured." }, { status: 503 });
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Please sign in again to manage appointments." }, { status: 401 });
  }

  const result = parsed.data.action === "status"
    ? await supabase.rpc("set_appointment_status", {
      p_appointment_id: id,
      p_status: parsed.data.status
    })
    : await supabase.rpc("reschedule_appointment", {
      p_appointment_id: id,
      p_starts_at: new Date(parsed.data.startsAt).toISOString()
    });
  const { data, error } = result;
  if (error) {
    console.error("Appointment status change failed:", error.code, error.message);
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : ["22023", "23P01"].includes(error.code) ? 409 : 500;
    const message = error.code === "42501"
      ? "Your account cannot manage appointments."
      : error.code === "P0002"
        ? "Appointment not found."
        : error.code === "23P01"
          ? "That time conflicts with another pending or confirmed appointment. Choose another slot."
        : error.code === "22023"
          ? error.message
          : "Appointment could not be updated. Check the salon database and try again.";
    return NextResponse.json({ error: message }, { status });
  }
  if (parsed.data.action === "reschedule") {
    const schedule = Array.isArray(data) ? data[0] : null;
    if (!schedule || typeof schedule.starts_at !== "string" || typeof schedule.ends_at !== "string") {
      console.error("Appointment reschedule returned no updated schedule.");
      return NextResponse.json({ error: "The updated appointment time could not be confirmed." }, { status: 503 });
    }
    return NextResponse.json({ success: true, ...schedule });
  }
  return NextResponse.json({ success: true, status: parsed.data.status });
}
