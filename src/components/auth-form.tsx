"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, LoaderCircle } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { BrandLogo } from "@/components/brand-logo";

type AuthMode = "login" | "register" | "admin";

export function AuthForm({ mode, nextPath }: { mode: AuthMode; nextPath?: string }) {
  const router = useRouter();
  const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL &&
    (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY));
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [registrationName, setRegistrationName] = useState("");

  const isRegister = mode === "register";
  const isAdmin = mode === "admin";
  const heading = isAdmin ? "Salon team sign in." : isRegister ? "Make yourself at home." : "Welcome back.";

  async function resendCode() {
    setError("");
    setNotice("");
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured. Add your project URL and anon/publishable key to .env.local, then restart the app.");
      return;
    }
    setBusy(true);
    try {
      const { error: sendError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: isRegister && !isAdmin,
          ...(isRegister ? { data: { full_name: registrationName } } : {})
        }
      });
      if (sendError) throw getOtpRequestError(sendError, isRegister);
      setNotice(`A new verification code was requested for ${email}. Check your inbox and spam folder.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The code could not be resent. Please try again.");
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
    let enteredEmail = email;
    if (!codeSent) {
      enteredEmail = String(formData.get("email") ?? "").trim().toLowerCase();
      if (!zEmailIsValid(enteredEmail)) {
        setError("Enter a valid email address, such as name@example.com.");
        return;
      }
      if (isRegister && fullName.length < 2) {
        setError("Enter your name so we can create your customer profile.");
        return;
      }
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured. Add your project URL and anon/publishable key to .env.local, then restart the app.");
      return;
    }
    setBusy(true);
    try {
      if (!codeSent) {
        const { error: sendError } = await supabase.auth.signInWithOtp({
          email: enteredEmail,
          options: {
            shouldCreateUser: isRegister && !isAdmin,
            ...(isRegister ? { data: { full_name: fullName } } : {})
          }
        });
        if (sendError) throw getOtpRequestError(sendError, isRegister);
        setEmail(enteredEmail);
        setRegistrationName(fullName);
        setCodeSent(true);
        setNotice(`A verification code was requested for ${enteredEmail}. Check your inbox and spam folder.`);
        return;
      }

      const token = String(formData.get("token") ?? "").trim();
      if (!/^[0-9]{4,12}$/.test(token)) {
        setError("Enter the verification code from your email.");
        return;
      }

      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token,
        type: "email"
      });
      if (verifyError) {
        const code = "code" in verifyError ? String(verifyError.code) : "";
        const message = verifyError.message.toLowerCase();
        if (code === "otp_expired" || message.includes("expired") || message.includes("invalid") || message.includes("token has expired")) {
          setError("That code is invalid or has expired. Request a new email code and try again.");
          return;
        }
        throw verifyError;
      }
      if (!data.user) throw new Error("The verification completed without a customer account.");

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role, active")
        .eq("id", data.user.id)
        .maybeSingle();
      if (profileError) throw profileError;

      const permitted = profile?.active && (isAdmin
        ? ["owner", "admin", "receptionist"].includes(profile.role)
        : profile.role === "customer");
      if (!permitted) {
        await supabase.auth.signOut();
        throw new Error(isAdmin
          ? "This verified account does not have salon staff access. Ask the owner to provision your role."
          : "This account is not a customer account. Use the salon team sign-in if you are staff.");
      }

      const safeNext = getSafeNextPath(nextPath);
      router.replace(isAdmin ? "/admin" : safeNext ?? "/customer");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const authSwitchPath = isRegister ? "/login" : "/register";
  const safeNextPath = getSafeNextPath(nextPath);
  const authSwitchHref = safeNextPath
    ? `${authSwitchPath}?${new URLSearchParams({ next: safeNextPath })}`
    : authSwitchPath;

  return <main className="flex min-h-screen items-center justify-center bg-[#f3f1ec] px-5 py-12 text-[#191917]">
    <section className="w-full max-w-[440px] border border-black/10 bg-white p-7 sm:p-10">
      <BrandLogo tone="light" className="h-[50px] w-[232px]" />
      <p className="eyebrow mt-10">{isAdmin ? "Salon desk · secure access" : "Your visits, your way"}</p>
      <h1 className="serif mt-3 text-4xl">{heading}</h1>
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
        Email code delivery depends on your Supabase Auth email provider and email template settings.
      </div>
      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        {isRegister && !codeSent && <label className="block text-[9px] uppercase tracking-[.15em]">Your name
          <input name="fullName" required minLength={2} maxLength={120} autoComplete="name" value={registrationName} onChange={(event) => setRegistrationName(event.target.value)} className="mt-2 block w-full border border-black/15 px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]" />
        </label>}
        {!codeSent ? <label className="block text-[9px] uppercase tracking-[.15em]">Email address
          <input name="email" type="email" required autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 block w-full border border-black/15 px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]" placeholder="you@example.com" />
        </label> : <>
          <div className="text-xs text-[#79776f]">Code requested for {email}. <button type="button" onClick={() => { setCodeSent(false); setNotice(""); setError(""); }} className="underline underline-offset-2">Change email</button></div>
          <label className="block text-[9px] uppercase tracking-[.15em]">One-time code
            <input name="token" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4,12}" maxLength={12} className="mt-2 block w-full border border-black/15 px-4 py-3 text-sm tracking-[.2em] outline-none focus:border-[#b99a61]" placeholder="Enter email code" />
          </label>
        </>}
        {error && <p role="alert" className="text-xs leading-5 text-red-700">{error}</p>}
        {notice && <p role="status" className="text-xs leading-5 text-[#756039]">{notice}</p>}
        {codeSent && <button type="button" disabled={busy} onClick={resendCode} className="text-xs underline underline-offset-2 disabled:opacity-50">Resend email code</button>}
        <button disabled={busy} className="w-full bg-[#171715] py-4 text-[10px] font-bold uppercase tracking-[.15em] text-white transition hover:bg-[#36342f] disabled:cursor-wait disabled:opacity-60">
          {busy ? <><LoaderCircle size={14} className="mr-2 inline animate-spin" /> Please wait</> : codeSent ? "Verify and continue" : "Send one-time code"}
          {!busy && <ArrowRight size={14} className="ml-3 inline" />}
        </button>
      </form>
      <div className="mt-6 border-t border-black/10 pt-5 text-xs leading-6 text-[#79776f]">
        {isAdmin ? <Link href="/login" className="underline underline-offset-2">Customer sign in</Link> : isRegister
          ? <>Already have an account? <Link href={authSwitchHref} className="underline underline-offset-2">Sign in</Link></>
          : <>New here? <Link href={authSwitchHref} className="underline underline-offset-2">Create a customer account</Link></>}
      </div>
      <Link href="/" className="mt-5 inline-flex items-center gap-2 text-[9px] uppercase tracking-widest text-[#987844]"><ArrowLeft size={12} /> Back to the salon</Link>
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

function getOtpRequestError(error: Error, isRegister: boolean) {
  if (isRegister && error.message.toLowerCase().includes("signups not allowed for otp")) {
    return new Error(
      "Supabase rejected new-customer OTP registration for the project configured in this app. Confirm that sign-ups are enabled for that exact project; email confirmation can remain enabled."
    );
  }
  return error;
}

function zEmailIsValid(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}
