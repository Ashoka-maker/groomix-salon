import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const moderationSchema = z.object({
  id: z.string().uuid(),
  isPublic: z.boolean(),
  staffComments: z.string().trim().max(1000).optional()
});

async function getFeedbackManager() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, error: "Supabase is not configured.", status: 503 } as const;
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase: null, error: "Sign in with an active salon staff account.", status: 401 } as const;
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return { supabase: null, error: "Your staff permissions could not be verified.", status: 503 } as const;
  if (!profile?.active || !["owner", "admin", "receptionist"].includes(profile.role)) {
    return { supabase: null, error: "Your account cannot moderate feedback.", status: 403 } as const;
  }
  return { supabase, error: null, status: 200 } as const;
}

export async function GET() {
  const access = await getFeedbackManager();
  if (!access.supabase) return NextResponse.json({ error: access.error }, { status: access.status });
  const [feedbackResult, summaryResult] = await Promise.all([
    access.supabase
      .from("feedback")
      .select("id, rating, comments, staff_comments, hygiene_comments, private, flagged_for_review, created_at, customers(full_name), appointments(starts_at, status)")
      .order("created_at", { ascending: false })
      .limit(100),
    access.supabase.rpc("get_public_feedback_summary")
  ]);
  if (feedbackResult.error || summaryResult.error) {
    console.error(
      "Could not load feedback for moderation:",
      feedbackResult.error?.code ?? summaryResult.error?.code,
      feedbackResult.error?.message ?? summaryResult.error?.message
    );
    return NextResponse.json({ error: "Customer feedback could not be loaded." }, { status: 503 });
  }
  return NextResponse.json({ feedback: feedbackResult.data, summary: summaryResult.data?.[0] ?? null });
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
  const parsed = moderationSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid feedback moderation request." }, { status: 400 });
  const access = await getFeedbackManager();
  if (!access.supabase) return NextResponse.json({ error: access.error }, { status: access.status });

  const { error } = await access.supabase
    .from("feedback")
    .update({
      private: !parsed.data.isPublic,
      staff_comments: parsed.data.staffComments || null
    })
    .eq("id", parsed.data.id);
  if (error) {
    console.error("Could not moderate customer feedback:", error.code, error.message);
    return NextResponse.json({ error: "Feedback moderation could not be saved." }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
