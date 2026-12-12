import { z } from "zod";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  status: z.enum(["confirmed", "cancelled", "completed"])
});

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

  const { error } = await supabase.rpc("set_appointment_status", {
    p_appointment_id: id,
    p_status: parsed.data.status
  });
  if (error) {
    console.error("Appointment status change failed:", error.code, error.message);
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "22023" ? 409 : 500;
    const message = error.code === "42501"
      ? "Your account cannot manage appointments."
      : error.code === "P0002"
        ? "Appointment not found."
        : error.code === "22023"
          ? error.message
          : "Appointment could not be updated. Check the salon database and try again.";
    return NextResponse.json({ error: message }, { status });
  }
  return NextResponse.json({ success: true, status: parsed.data.status });
}
