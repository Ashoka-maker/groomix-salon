import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseConfig } from "@/lib/supabase/config";

const querySchema = z.object({
  serviceSlug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export async function GET(request: Request) {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a valid service and appointment date." }, { status: 400 });
  }
  const date = new Date(`${parsed.data.date}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== parsed.data.date) {
    return NextResponse.json({ error: "Choose a valid appointment date." }, { status: 400 });
  }

  const config = getSupabaseConfig();
  if (!config) {
    return NextResponse.json({ error: "Appointment availability is unavailable until Supabase is configured." }, { status: 503 });
  }
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await supabase.rpc("get_available_appointment_slots", {
    p_service_slug: parsed.data.serviceSlug,
    p_date: parsed.data.date
  });
  if (error) {
    console.error("Could not load appointment availability:", error.code, error.message);
    const invalid = error.code === "22023";
    return NextResponse.json(
      { error: invalid ? error.message : "Appointment availability could not be loaded." },
      { status: invalid ? 400 : 503 }
    );
  }
  if (!data) {
    console.error("Appointment availability returned no slot result.");
    return NextResponse.json({ error: "Appointment availability could not be loaded." }, { status: 503 });
  }
  return NextResponse.json({ slots: data.map((item: { slot: string }) => item.slot) });
}
