import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const area = request.nextUrl.searchParams.get("area") === "staff" ? "staff" : "customer";
  const requestedNext = getSafeNextPath(request.nextUrl.searchParams.get("next"));
  const nextPath = area === "staff"
    ? (requestedNext && isAdminPath(requestedNext) ? requestedNext : "/admin")
    : (requestedNext && !isAdminPath(requestedNext) ? requestedNext : "/customer");
  const isStaffDestination = area === "staff";
  const signInPath = isStaffDestination ? "/admin/login" : "/login";
  const code = request.nextUrl.searchParams.get("code");
  const supabase = await createSupabaseServerClient();

  if (!code || !supabase) return redirectToSignIn(request, signInPath, nextPath, "link");

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    console.error("Could not exchange Supabase authentication code:", exchangeError.message);
    return redirectToSignIn(request, signInPath, nextPath, "link");
  }

  function isAdminPath(path: string) {
    return path === "/admin" || path.startsWith("/admin/");
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user || !user.email_confirmed_at) {
    if (userError) console.error("Could not verify Supabase callback session:", userError.message);
    await supabase.auth.signOut();
    return redirectToSignIn(request, signInPath, nextPath, "verification");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not load profile after verified sign-in:", profileError.code, profileError.message);
    await supabase.auth.signOut();
    return redirectToSignIn(request, signInPath, nextPath, "profile");
  }

  const allowed = profile?.active && (isStaffDestination
    ? ["owner", "admin", "receptionist"].includes(profile.role)
    : profile.role === "customer");
  if (!allowed) {
    await supabase.auth.signOut();
    return redirectToSignIn(request, signInPath, nextPath, profile ? "role" : "profile");
  }

  return NextResponse.redirect(new URL(nextPath, request.url));
}

function getSafeNextPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    return new URL(value, "https://groomix.invalid").origin === "https://groomix.invalid"
      ? value
      : null;
  } catch {
    return null;
  }
}

function redirectToSignIn(request: NextRequest, path: string, next: string, reason: string) {
  const destination = new URL(path, request.url);
  destination.searchParams.set("next", next);
  destination.searchParams.set("error", reason);
  return NextResponse.redirect(destination);
}
