"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";

export function CancelAppointmentButton({ appointmentId }: { appointmentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function cancel() {
    if (!window.confirm("Cancel this appointment request?")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/customer/appointments/${appointmentId}/cancel`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Appointment could not be cancelled.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Appointment could not be cancelled.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="text-right">
    <button disabled={busy} onClick={cancel} className="border border-red-200 px-3 py-2 text-[9px] uppercase tracking-wider text-red-700 disabled:opacity-50">{busy ? "Cancelling…" : "Cancel appointment"}</button>
    {error && <p role="alert" className="mt-1 max-w-[190px] text-[9px] leading-4 text-red-700">{error}</p>}
  </div>;
}

export function CustomerFeedbackForm({ appointmentId }: { appointmentId: string }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const formData = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const response = await fetch("/api/customer/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId,
          rating,
          comments: formData.get("comments"),
          staffComments: formData.get("staffComments"),
          hygieneComments: formData.get("hygieneComments")
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Feedback could not be saved.");
      setSubmitted(true);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Feedback could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  if (submitted) return <p role="status" className="text-[10px] text-green-700">Thank you. Your feedback is saved privately for salon review.</p>;

  return <details className="mt-4 max-w-xl">
    <summary className="cursor-pointer text-[9px] font-medium uppercase tracking-wider text-[#80683e]">Leave feedback</summary>
    <form onSubmit={submit} className="mt-3 space-y-3 border-l-2 border-[#c9a96e] pl-4">
      <fieldset><legend className="text-[9px] uppercase tracking-wider text-[#77746c]">Overall rating</legend><div className="mt-2 flex gap-1">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" onClick={() => setRating(value)} aria-label={`${value} star${value === 1 ? "" : "s"}`} className={value <= rating ? "text-[#a7864b]" : "text-[#c7c4bd]"}><Star size={18} fill={value <= rating ? "currentColor" : "none"} /></button>)}</div></fieldset>
      <label className="block text-[9px] uppercase tracking-wider text-[#77746c]">Your experience<textarea required minLength={3} maxLength={2000} name="comments" rows={2} className="mt-1 block w-full border border-black/15 px-3 py-2 text-xs normal-case tracking-normal" placeholder="Tell us how it went" /></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-[9px] uppercase tracking-wider text-[#77746c]">Staff (optional)<textarea maxLength={1000} name="staffComments" rows={2} className="mt-1 block w-full border border-black/15 px-3 py-2 text-xs normal-case tracking-normal" /></label><label className="block text-[9px] uppercase tracking-wider text-[#77746c]">Hygiene (optional)<textarea maxLength={1000} name="hygieneComments" rows={2} className="mt-1 block w-full border border-black/15 px-3 py-2 text-xs normal-case tracking-normal" /></label></div>
      {error && <p role="alert" className="text-[10px] text-red-700">{error}</p>}
      <button disabled={busy || rating === 0} className="bg-[#191917] px-4 py-2 text-[9px] uppercase tracking-wider text-white disabled:opacity-50">{busy ? "Saving…" : "Submit private feedback"}</button>
    </form>
  </details>;
}
