import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const serviceSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  category: z.string().trim().min(2).max(50),
  description: z.string().trim().max(1000).default(""),
  priceRupees: z.number().finite().min(0).max(100000).refine((value) => Number.isInteger(value * 100), "Use at most two decimal places."),
  durationMinutes: z.number().int().min(5).max(240),
  displayOrder: z.number().int().min(0).max(10000),
  active: z.boolean(),
  priceApproved: z.boolean()
});

async function getManager() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, error: "Supabase is not configured.", status: 503 } as const;
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase: null, error: "Sign in with an owner or admin account.", status: 401 } as const;
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return { supabase: null, error: "Your staff permissions could not be verified.", status: 503 } as const;
  if (!profile?.active || !["owner", "admin"].includes(profile.role)) {
    return { supabase: null, error: "Only an active owner or admin can manage services and prices.", status: 403 } as const;
  }
  return { supabase, error: null, status: 200 } as const;
}

export async function GET() {
  const access = await getManager();
  if (!access.supabase) return NextResponse.json({ error: access.error }, { status: access.status });
  const { data, error } = await access.supabase
    .from("services")
    .select("id, name, slug, category, description, price_paise, duration_minutes, display_order, active, price_approved")
    .order("display_order")
    .order("name");
  if (error) {
    console.error("Could not load salon services for management:", error.code, error.message);
    return NextResponse.json({ error: "Services could not be loaded." }, { status: 503 });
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
  const parsed = serviceSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Check the service fields and price format." }, { status: 400 });
  if ((parsed.data.active && !parsed.data.priceApproved) ||
      (parsed.data.priceApproved && parsed.data.priceRupees <= 0)) {
    return NextResponse.json({ error: "Approve a positive price before activating this service." }, { status: 400 });
  }
  const access = await getManager();
  if (!access.supabase) return NextResponse.json({ error: access.error }, { status: access.status });

  const { id, priceRupees, ...fields } = parsed.data;
  const payload = {
    name: fields.name,
    slug: fields.slug,
    category: fields.category,
    description: fields.description,
    price_paise: Math.round(priceRupees * 100),
    duration_minutes: fields.durationMinutes,
    display_order: fields.displayOrder,
    active: fields.active,
    price_approved: fields.priceApproved
  };
  const result = id
    ? await access.supabase.from("services").update(payload).eq("id", id).select("id").maybeSingle()
    : await access.supabase.from("services").insert(payload).select("id").maybeSingle();
  if (result.error) {
    console.error("Could not save salon service:", result.error.code, result.error.message);
    const conflict = result.error.code === "23505";
    return NextResponse.json({ error: conflict ? "A service with that name or slug already exists." : "Service could not be saved." }, { status: conflict ? 409 : 400 });
  }
  if (!result.data) return NextResponse.json({ error: "Service not found." }, { status: 404 });
  return NextResponse.json({ success: true, id: result.data.id }, { status: id ? 200 : 201 });
}
