"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

export function SignOutButton() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not sign out.");
      router.replace("/");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign out. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="text-right">
    <button onClick={signOut} disabled={busy} className="text-[10px] uppercase tracking-[.13em] text-[#77746c] disabled:opacity-50">
      <LogOut size={13} className="mr-2 inline" />{busy ? "Signing out…" : "Sign out"}
    </button>
    {error && <p role="alert" className="mt-1 text-[10px] text-red-700">{error}</p>}
  </div>;
}
