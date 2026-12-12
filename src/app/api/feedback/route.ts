import { NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const config = getSupabaseConfig();
  if (!config) return NextResponse.json({ reviews: [], average: null, count: 0 });

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ reviews: [], average: null, count: 0 });
  const [reviewsResult, summaryResult] = await Promise.all([
    supabase.rpc("get_public_feedback"),
    supabase.rpc("get_public_feedback_summary")
  ]);
  if (reviewsResult.error || summaryResult.error) {
    console.error(
      "Could not load approved customer reviews:",
      reviewsResult.error?.code ?? summaryResult.error?.code,
      reviewsResult.error?.message ?? summaryResult.error?.message
    );
    return NextResponse.json({ error: "Customer reviews could not be loaded." }, { status: 503 });
  }

  const reviews = reviewsResult.data ?? [];
  const summary = summaryResult.data?.[0];
  return NextResponse.json({
    reviews,
    average: summary?.average_rating ?? null,
    count: Number(summary?.review_count ?? 0)
  });
}
