"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, LoaderCircle } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { BrandLogo } from "@/components/brand-logo";

type AuthMode = "login" | "register" | "admin";

export function AuthForm({
  mode,
  nextPath,
  callbackError
}: {
  mode: AuthMode;
  nextPath?: string;
  callbackError?: string;
}) {
  const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL &&
    (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY));
  const [linkSent, setLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [registrationName, setRegistrationName] = useState("");

  const isRegister = mode === "register";
  const isAdmin = mode === "admin";
  const heading = isAdmin ? "Salon team sign in." : isRegister ? "Make yourself at home." : "Welcome back.";
  const requestedDestination = getSafeNextPath(nextPath);
  const destination = isAdmin
    ? (requestedDestination && isAdminPath(requestedDestination) ? requestedDestination : "/admin")
    : (requestedDestination && !isAdminPath(requestedDestination) ? requestedDestination : "/customer");
  async function sendMagicLink(toEmail: string, fullName = registrationName) {
    setError("");
    setNotice("");
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured. Add your project URL and anon/publishable key to .env.local, then restart the app.");
      return;
    }

    setBusy(true);
    try {
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      callbackUrl.searchParams.set("next", destination);
      callbackUrl.searchParams.set("area", isAdmin ? "staff" : "customer");
      const { error: sendError } = await supabase.auth.signInWithOtp({
        email: toEmail,
        options: {
          shouldCreateUser: isRegister && !isAdmin,
          emailRedirectTo: callbackUrl.toString(),
          ...(isRegister ? { data: { full_name: fullName } } : {})
        }
      });
      if (sendError) throw getOtpRequestError(sendError, isRegister);
      setEmail(toEmail);
      setRegistrationName(fullName);
      setLinkSent(true);
      setNotice(`A secure sign-in link was sent to ${toEmail}. Open it in this browser to continue.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The sign-in link could not be sent. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const formData = new FormData(event.currentTarget);
    const fullName = String(formData.get("fullName") ?? "").trim();
    const enteredEmail = String(formData.get("email") ?? "").trim().toLowerCase();
    if (!zEmailIsValid(enteredEmail)) {
      setError("Enter a valid email address, such as name@example.com.");
      return;
    }
    if (isRegister && fullName.length < 2) {
      setError("Enter your name so we can create your customer profile.");
      return;
    }
    await sendMagicLink(enteredEmail, fullName);
  }

  const authSwitchPath = isRegister ? "/login" : "/register";
  const safeNextPath = getSafeNextPath(nextPath);
  const authSwitchHref = safeNextPath
    ? `${authSwitchPath}?${new URLSearchParams({ next: safeNextPath })}`
    : authSwitchPath;

  return <main className="flex min-h-screen items-center justify-center bg-[#f3f1ec] px-4 py-8 text-[#191917] sm:px-5 sm:py-12">
    <section className="w-full max-w-[440px] min-w-0 border border-black/10 bg-white p-5 sm:p-10">
      <BrandLogo tone="light" className="h-[44px] w-[205px] max-w-full sm:h-[50px] sm:w-[232px]" />
      <p className="eyebrow mt-10">{isAdmin ? "Salon desk · secure access" : "Your visits, your way"}</p>
      <h1 className="serif mt-3 break-words text-3xl sm:text-4xl">{heading}</h1>
      <p className="mt-3 text-sm leading-6 text-[#79776f]">
        {isAdmin
          ? "Sign in with the email address attached to your provisioned staff account."
          : isRegister
            ? "Create your customer account with your name and verified email address."
            : "Sign in with your verified email address to see your visits."}
      </p>
      {!supabaseConfigured && <div role="status" className="mt-5 border border-[#d6c9a9] bg-[#eee8d8] px-3 py-2 text-[10px] leading-5 text-[#665634]">
        Supabase is not configured in this environment. Add the project URL and anon/publishable key to `.env.local`, then restart the app.
      </div>}
      <div className="mt-5 border border-[#e7e1d4] bg-[#faf9f6] px-3 py-2 text-[10px] leading-5 text-[#77746c]">
        We&apos;ll email you a secure sign-in link. Your email must be verified before your customer account can be used.
      </div>
      {callbackError && <p role="alert" className="mt-4 text-xs leading-5 text-red-700">{getCallbackErrorMessage(callbackError)}</p>}
      {!linkSent ? <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        {isRegister && <label className="block text-[9px] uppercase tracking-[.15em]">Your name
          <input name="fullName" required minLength={2} maxLength={120} autoComplete="name" value={registrationName} onChange={(event) => setRegistrationName(event.target.value)} className="mt-2 block w-full border border-black/15 px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]" />
        </label>}
        <label className="block text-[9px] uppercase tracking-[.15em]">Email address
          <input name="email" type="email" required autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 block w-full border border-black/15 px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]" placeholder="you@example.com" />
        </label>
        {error && <p role="alert" className="text-xs leading-5 text-red-700">{error}</p>}
        <button disabled={busy} className="w-full bg-[#171715] py-4 text-[10px] font-bold uppercase tracking-[.15em] text-white transition hover:bg-[#36342f] disabled:cursor-wait disabled:opacity-60">
          {busy ? <><LoaderCircle size={14} className="mr-2 inline animate-spin" /> Please wait</> : "Email me a sign-in link"}
          {!busy && <ArrowRight size={14} className="ml-3 inline" />}
        </button>
      </form> : <div className="mt-6 space-y-4">
        <p role="status" className="break-words text-sm leading-6 text-[#302e29]">{notice}</p>
        {error && <p role="alert" className="text-xs leading-5 text-red-700">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void sendMagicLink(email)} className="min-h-11 text-xs underline underline-offset-2 disabled:opacity-50">
          {busy ? "Sending…" : "Resend sign-in link"}
        </button>
        <button type="button" onClick={() => { setLinkSent(false); setNotice(""); setError(""); }} className="ml-4 min-h-11 text-xs underline underline-offset-2">
          Change email
        </button>
      </div>}
      <div className="mt-6 border-t border-black/10 pt-5 text-xs leading-6 text-[#79776f]">
        {isAdmin ? <Link href="/login" className="underline underline-offset-2">Customer sign in</Link> : isRegister
          ? <>Already have an account? <Link href={authSwitchHref} className="underline underline-offset-2">Sign in</Link></>
          : <>New here? <Link href={authSwitchHref} className="underline underline-offset-2">Create a customer account</Link></>}
      </div>
      <Link href="/" className="mt-5 inline-flex min-h-11 items-center gap-2 text-[9px] uppercase tracking-widest text-[#987844]"><ArrowLeft size={12} /> Back to the salon</Link>
    </section>
  </main>;
}

function getSafeNextPath(requestedNext: string | undefined) {
  if (!requestedNext || !requestedNext.startsWith("/") || requestedNext.startsWith("//")) return null;
  try {
    return new URL(requestedNext, "https://groomix.invalid").origin === "https://groomix.invalid"
      ? requestedNext
      : null;
  } catch {
    return null;
  }
}

function isAdminPath(path: string) {
  return path === "/admin" || path.startsWith("/admin/");
}

function getCallbackErrorMessage(reason: string) {
  if (reason === "profile") return "Your verified email could not be linked to a customer profile. Please contact the salon for help.";
  if (reason === "role") return "This account does not have access to this sign-in area.";
  if (reason === "verification") return "Your email verification could not be confirmed. Open a fresh sign-in link from your inbox.";
  return "This sign-in link is invalid or expired. Request a new link and open it on this device.";
}

function getOtpRequestError(error: Error, isRegister: boolean) {
  if (isRegister && error.message.toLowerCase().includes("signups not allowed for otp")) {
    return new Error(
      "Supabase rejected customer registration for the project configured in this app. Confirm sign-ups are enabled for that project; email confirmation can remain enabled."
    );
  }
  return error;
}

function zEmailIsValid(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}
