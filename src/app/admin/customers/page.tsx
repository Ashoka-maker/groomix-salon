import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return <ModuleUnavailable />;
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return <ModuleUnavailable message="Sign in with a staff account to access salon records." />;
  const { data: profile, error: profileError } = await supabase.from("profiles").select("role, active").eq("id", user.id).maybeSingle();
  if (profileError || !profile?.active || !["owner", "admin", "receptionist"].includes(profile.role)) {
    return <ModuleUnavailable message="This account does not have permission to access customer records." />;
  }
  return <ModuleUnavailable message="Live customer search, profile editing, segmentation, and CSV export are not part of this stage. No sample customer information is shown." />;
}

function ModuleUnavailable({ message = "Customer CRM is not implemented in this stage." }: { message?: string }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#f3f1ec] p-6 text-[#191917]"><div className="max-w-lg border border-black/10 bg-white p-8 text-center"><p className="eyebrow">Salon desk · customer records</p><h1 className="serif mt-3 text-3xl">CRM not available yet.</h1><p className="mt-4 text-sm leading-6 text-[#79776f]">{message}</p><Link href="/admin" className="mt-6 inline-block border-b border-[#b99a61] pb-2 text-[10px] uppercase tracking-widest"><ArrowLeft size={12} className="mr-2 inline" /> Back to live appointments</Link></div></main>;
}
