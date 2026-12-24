import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BookingExperience } from "@/components/booking-experience";

export const dynamic = "force-dynamic";

export default async function BookingPage({
  searchParams
}: {
  searchParams: Promise<{
    service?: string | string[];
    date?: string | string[];
    time?: string | string[];
    custom?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const initialServiceSlug = firstQueryValue(params.service) ?? "";
  const requestedDate = firstQueryValue(params.date);
  const requestedTime = firstQueryValue(params.time);
  const initialDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : "";
  const initialTime = requestedTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(requestedTime) ? requestedTime : "";
  const initialCustomRequest = firstQueryValue(params.custom) === "1";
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
      initialDate={initialDate}
      initialTime={initialTime}
      initialCustomRequest={initialCustomRequest}
      isAuthenticatedCustomer={isAuthenticatedCustomer}
      customerEmail={customerEmail}
    />
  );
}

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
