"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

type Status = "requested" | "confirmed" | "checked_in" | "in_service" | "completed" | "cancelled" | "rejected" | "no_show";

export function AppointmentActions({ id, status }: { id: string; status: Status }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function changeStatus(nextStatus: "confirmed" | "cancelled" | "completed") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/appointments/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus })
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

  const allowed: Array<"confirmed" | "cancelled" | "completed"> = status === "requested"
    ? ["confirmed", "cancelled"]
    : status === "confirmed" || status === "checked_in" || status === "in_service"
      ? ["completed", "cancelled"]
      : [];

  return <div className="min-w-[155px]">
    <div className="flex flex-wrap gap-2">
      {allowed.map((nextStatus) => <button
        key={nextStatus}
        disabled={busy}
        onClick={() => changeStatus(nextStatus)}
        className={`rounded border px-2 py-1 text-[9px] uppercase tracking-wider transition disabled:opacity-50 ${nextStatus === "cancelled" ? "border-red-200 text-red-700 hover:bg-red-50" : "border-[#c6a66a]/60 text-[#705b36] hover:bg-[#f5f0e5]"}`}
      >
        {busy ? <LoaderCircle size={11} className="animate-spin" /> : nextStatus}
      </button>)}
      {allowed.length === 0 && <span className="text-[9px] text-[#89877f]">No actions</span>}
    </div>
    {error && <p role="alert" className="mt-1 max-w-[190px] text-[9px] leading-4 text-red-700">{error}</p>}
  </div>;
}
