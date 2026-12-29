"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, LoaderCircle } from "lucide-react";

type Status = "requested" | "confirmed" | "checked_in" | "in_service" | "completed" | "cancelled" | "rejected" | "no_show";
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

export function AppointmentActions({ id, status, startsAt, endsAt }: { id: string; status: Status; startsAt: string; endsAt: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rescheduling, setRescheduling] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const interval = window.setInterval(updateTime, 15_000);
    return () => window.clearInterval(interval);
  }, []);

  async function changeStatus(nextStatus: "confirmed" | "rejected" | "cancelled" | "completed") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/appointments/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "status", status: nextStatus })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Appointment could not be updated.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Appointment could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function reschedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const formData = new FormData(event.currentTarget);
    const date = String(formData.get("date") ?? "");
    const time = String(formData.get("time") ?? "");
    if (!date || !time) {
      setError("Choose a new date and time.");
      setBusy(false);
      return;
    }

    try {
      const response = await fetch(`/api/admin/appointments/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reschedule",
          startsAt: new Date(`${date}T${time}:00+05:30`).toISOString()
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Appointment could not be rescheduled.");
      setRescheduling(false);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Appointment could not be rescheduled.");
    } finally {
      setBusy(false);
    }
  }

  const canComplete = now !== null && Date.parse(endsAt) <= now;
  const allowed: Array<"confirmed" | "rejected" | "cancelled" | "completed"> = status === "requested"
    ? ["confirmed", "rejected", "cancelled"]
    : status === "confirmed" || status === "checked_in" || status === "in_service"
      ? canComplete ? ["completed", "cancelled"] : ["cancelled"]
      : [];
  const startsAtDate = new Date(startsAt);
  const minimumDate = dateFormatter.format(new Date());
  const maximumDate = dateFormatter.format(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000));
  const initialDate = dateFormatter.format(startsAtDate);
  const initialTime = timeFormatter.format(startsAtDate);

  return <div className="min-w-0">
    <div className="flex flex-wrap gap-2">
      {allowed.map((nextStatus) => <button
        key={nextStatus}
        disabled={busy}
        onClick={() => changeStatus(nextStatus)}
        className={`min-h-10 rounded border px-3 py-2 text-[9px] uppercase tracking-wider transition disabled:opacity-50 ${nextStatus === "cancelled" || nextStatus === "rejected" ? "border-red-200 text-red-700 hover:bg-red-50" : "border-[#c6a66a]/60 text-[#705b36] hover:bg-[#f5f0e5]"}`}
      >
        {busy ? <LoaderCircle size={11} className="animate-spin" /> : nextStatus === "confirmed" ? "Confirm" : nextStatus === "rejected" ? "Reject" : nextStatus === "completed" ? "Complete" : nextStatus}
      </button>)}
      {!canComplete && ["confirmed", "checked_in", "in_service"].includes(status) && <span className="self-center text-[9px] text-[#89877f]">Complete after scheduled end</span>}
      {["requested", "confirmed"].includes(status) && <button
        type="button"
        disabled={busy}
        onClick={() => setRescheduling((value) => !value)}
        className="inline-flex min-h-10 items-center gap-1 rounded border border-[#c6a66a]/60 px-3 py-2 text-[9px] uppercase tracking-wider text-[#705b36] disabled:opacity-50"
      ><CalendarClock size={11} /> Reschedule</button>}
      {allowed.length === 0 && !["requested", "confirmed"].includes(status) && <span className="text-[9px] text-[#89877f]">No actions</span>}
    </div>
    {rescheduling && <form onSubmit={reschedule} className="mt-2 min-w-0 space-y-2 border border-black/10 bg-white p-3">
      <label className="block text-[8px] uppercase tracking-wider text-[#77746c]">New date
        <input required type="date" name="date" min={minimumDate} max={maximumDate} defaultValue={initialDate} className="mt-1 block min-h-11 w-full min-w-0 border border-black/15 px-2 py-2 text-[10px] normal-case tracking-normal" />
      </label>
      <label className="block text-[8px] uppercase tracking-wider text-[#77746c]">New start time
        <input required type="time" name="time" min="06:00" max="20:59" step={1800} defaultValue={initialTime} className="mt-1 block min-h-11 w-full min-w-0 border border-black/15 px-2 py-2 text-[10px] normal-case tracking-normal" />
      </label>
      <div className="flex gap-2">
        <button disabled={busy} className="bg-[#191917] px-2 py-1 text-[8px] uppercase tracking-wider text-white disabled:opacity-50">{busy ? "Saving…" : "Save time"}</button>
        <button type="button" disabled={busy} onClick={() => setRescheduling(false)} className="px-2 py-1 text-[8px] uppercase tracking-wider text-[#77746c]">Close</button>
      </div>
    </form>}
    {error && <p role="alert" className="mt-1 max-w-[190px] text-[9px] leading-4 text-red-700">{error}</p>}
  </div>;
}
