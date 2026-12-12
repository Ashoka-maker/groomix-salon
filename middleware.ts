import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "./src/lib/supabase/config";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isAdminPath = path.startsWith("/admin") && path !== "/admin/login";
  const isCustomerPath = path.startsWith("/customer");
  if (!isAdminPath && !isCustomerPath) return NextResponse.next();

  const config = getSupabaseConfig();
  if (!config) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      }
    }
  });

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    const login = request.nextUrl.clone();
    login.pathname = isAdminPath ? "/admin/login" : "/login";
    login.searchParams.set("next", path);
    return NextResponse.redirect(login);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();

  const allowed = !profileError && profile?.active &&
    (isAdminPath
      ? ["owner", "admin", "receptionist"].includes(profile.role)
      : profile.role === "customer");

  if (!allowed) {
    const target = request.nextUrl.clone();
    target.pathname = isAdminPath ? "/admin/login" : "/login";
    target.search = "";
    target.searchParams.set("error", "role");
    return NextResponse.redirect(target);
  }
  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/customer/:path*"]
};
