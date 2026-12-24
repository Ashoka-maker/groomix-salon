import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BookingExperience } from "@/components/booking-experience";

export const dynamic = "force-dynamic";

export default async function BookingPage({
  searchParams
}: {
  searchParams: Promise<{ service?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialServiceSlug = Array.isArray(params.service) ? params.service[0] ?? "" : params.service ?? "";
  const supabase = await createSupabaseServerClient();
  let isAuthenticatedCustomer = false;
  let customerEmail: string | null = null;

  if (supabase) {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) {
      console.error("Could not verify booking page session:", authError.message);
    } else if (user?.email && user.email_confirmed_at) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role, active")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) {
        console.error("Could not verify booking page customer profile:", profileError.code, profileError.message);
      } else if (profile?.active && profile.role === "customer") {
        isAuthenticatedCustomer = true;
        customerEmail = user.email;
      }
    }
  }

  return (
    <BookingExperience
      initialServiceSlug={initialServiceSlug}
      isAuthenticatedCustomer={isAuthenticatedCustomer}
      customerEmail={customerEmail}
    />
  );
}
