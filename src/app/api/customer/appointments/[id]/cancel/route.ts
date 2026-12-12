import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid appointment id." }, { status: 400 });
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Appointment cancellation is unavailable until Supabase is configured." }, { status: 503 });

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to cancel your appointment." }, { status: 401 });

  const { error } = await supabase.rpc("cancel_my_appointment", { p_appointment_id: id });
  if (error) {
    console.error("Customer appointment cancellation failed:", error.code, error.message);
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "22023" ? 409 : 500;
    return NextResponse.json({
      error: error.code === "22023"
        ? error.message
        : status === 404
          ? "This appointment is not available for cancellation."
          : status === 403
            ? "Sign in to the customer account linked to this appointment."
            : "Appointment cancellation failed. Please contact the salon."
    }, { status });
  }
  return NextResponse.json({ success: true });
}
