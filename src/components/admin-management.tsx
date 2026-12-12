"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";

type Service = {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  price_paise: number;
  duration_minutes: number;
  display_order: number;
  active: boolean;
  price_approved: boolean;
};

type Feedback = {
  id: string;
  rating: number;
  comments: string | null;
  staff_comments: string | null;
  hygiene_comments: string | null;
  private: boolean;
  flagged_for_review: boolean;
  created_at: string;
  customers: { full_name: string } | { full_name: string }[] | null;
  appointments: { starts_at: string; status: string } | { starts_at: string; status: string }[] | null;
};

const categories = [
  "Haircuts", "Beard styling", "Shaving", "Facials", "Skincare",
  "Hair spa", "Head massage", "Hair colouring", "Hair treatments", "Grooming packages"
];

export function AdminManagement({ canManageServices }: { canManageServices: boolean }) {
  const router = useRouter();
  const [services, setServices] = useState<Service[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [feedbackAverage, setFeedbackAverage] = useState<number | null>(null);
  const [feedbackCount, setFeedbackCount] = useState(0);
  const [editing, setEditing] = useState<Service | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const responses = await Promise.all([
        canManageServices ? fetch("/api/admin/services") : Promise.resolve(null),
        fetch("/api/admin/feedback")
      ]);
      if (responses[0]) {
        const result = await responses[0].json();
        if (!responses[0].ok) throw new Error(result.error ?? "Services could not be loaded.");
        setServices(result.services);
      }
      const feedbackResult = await responses[1].json();
      if (!responses[1].ok) throw new Error(feedbackResult.error ?? "Feedback could not be loaded.");
      setFeedback(feedbackResult.feedback);
      setFeedbackAverage(feedbackResult.summary?.average_rating ?? null);
      setFeedbackCount(Number(feedbackResult.summary?.review_count ?? 0));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Management data could not be loaded.");
    }
  }, [canManageServices]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const priceRupees = Number(formData.get("priceRupees"));
    if (!Number.isFinite(priceRupees)) {
      setError("Enter a valid service price in rupees.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editing ? { id: editing.id } : {}),
          name: formData.get("name"),
          slug: formData.get("slug"),
          category: formData.get("category"),
          description: formData.get("description"),
          priceRupees,
          durationMinutes: Number(formData.get("durationMinutes")),
          displayOrder: Number(formData.get("displayOrder")),
          active: formData.get("active") === "on",
          priceApproved: formData.get("priceApproved") === "on"
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Service could not be saved.");
      setEditing(null);
      setNotice("Service saved. Only active services with an approved price are public and bookable.");
      await load();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Service could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function moderate(item: Feedback) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, isPublic: item.private })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Feedback moderation could not be saved.");
      setNotice(item.private ? "Review approved for public display." : "Review hidden from the public website.");
      await load();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Feedback moderation could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-8 grid gap-6 xl:grid-cols-2">
    {canManageServices && <article className="border border-black/10 bg-white">
      <div className="flex items-center justify-between border-b border-black/10 p-5"><div><p className="eyebrow">Admin controls</p><h2 className="serif mt-2 text-2xl">Services & pricing</h2></div><span className="text-[9px] text-[#77746c]">{services.length} services</span></div>
      <div className="max-h-[520px] space-y-3 overflow-y-auto p-5">
        {services.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 border border-black/5 p-3">
          <div><p className="text-xs font-medium">{item.name} <span className="text-[9px] text-[#89877f]">· {item.category}</span></p><p className="mt-1 text-[10px] text-[#77746c]">{item.price_approved ? `₹${(item.price_paise / 100).toFixed(2)}` : "Price awaiting approval"} · {item.duration_minutes} min · {item.active ? "Active" : "Inactive"}</p></div>
          <button type="button" onClick={() => setEditing(item)} className="border border-[#c9a96e]/50 px-3 py-2 text-[9px] uppercase tracking-wider text-[#705b36]">Edit</button>
        </div>)}
        {services.length === 0 && <p className="text-xs text-[#77746c]">No services returned. Check the latest migration and owner/admin access.</p>}
      </div>
      <form key={editing?.id ?? "new"} className="space-y-3 border-t border-black/10 p-5" onSubmit={saveService}>
        <h3 className="serif text-xl">{editing ? `Edit ${editing.name}` : "Add a service"}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-[9px] uppercase tracking-wider">Service name<input required name="name" defaultValue={editing?.name ?? ""} className="mt-1 block w-full border border-black/15 px-3 py-2 text-sm normal-case tracking-normal" /></label>
          <label className="text-[9px] uppercase tracking-wider">URL slug<input required name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={editing?.slug ?? ""} className="mt-1 block w-full border border-black/15 px-3 py-2 text-sm normal-case tracking-normal" /></label>
          <label className="text-[9px] uppercase tracking-wider">Category<select name="category" defaultValue={editing?.category ?? categories[0]} className="mt-1 block w-full border border-black/15 bg-white px-3 py-2 text-sm normal-case tracking-normal">{editing?.category && !categories.includes(editing.category) && <option>{editing.category}</option>}{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
          <label className="text-[9px] uppercase tracking-wider">Price (₹)<input required type="number" min="0" max="100000" step="0.01" name="priceRupees" defaultValue={editing ? (editing.price_paise / 100).toFixed(2) : ""} className="mt-1 block w-full border border-black/15 px-3 py-2 text-sm normal-case tracking-normal" /></label>
          <label className="text-[9px] uppercase tracking-wider">Duration (minutes)<input required type="number" min="5" max="240" step="1" name="durationMinutes" defaultValue={editing?.duration_minutes ?? 30} className="mt-1 block w-full border border-black/15 px-3 py-2 text-sm normal-case tracking-normal" /></label>
          <label className="text-[9px] uppercase tracking-wider">Display order<input required type="number" min="0" step="1" name="displayOrder" defaultValue={editing?.display_order ?? (services.length + 1) * 10} className="mt-1 block w-full border border-black/15 px-3 py-2 text-sm normal-case tracking-normal" /></label>
        </div>
        <label className="block text-[9px] uppercase tracking-wider">Description<textarea name="description" rows={2} maxLength={1000} defaultValue={editing?.description ?? ""} className="mt-1 block w-full border border-black/15 px-3 py-2 text-sm normal-case tracking-normal" /></label>
        <div className="flex flex-wrap gap-5 text-[10px]"><label><input type="checkbox" name="active" defaultChecked={editing?.active ?? false} className="mr-2 accent-[#ad905b]" />Active</label><label><input type="checkbox" name="priceApproved" defaultChecked={editing?.price_approved ?? false} className="mr-2 accent-[#ad905b]" />Price approved by owner</label></div>
        <p className="text-[9px] leading-4 text-[#77746c]">Leave price approval unchecked until the owner confirms the final price. Inactive/unapproved services cannot be booked.</p>
        <div className="flex gap-3"><button disabled={busy} className="bg-[#191917] px-4 py-3 text-[9px] uppercase tracking-wider text-white disabled:opacity-50">{busy ? "Saving…" : "Save service"}</button>{editing && <button type="button" onClick={() => setEditing(null)} className="border border-black/15 px-4 py-3 text-[9px] uppercase tracking-wider">Cancel edit</button>}</div>
      </form>
    </article>}

    <article className="border border-black/10 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 p-5"><div><p className="eyebrow">Customer experience</p><h2 className="serif mt-2 text-2xl">Feedback moderation</h2></div><div className="text-right"><p className="serif text-2xl">{feedbackAverage === null ? "—" : Number(feedbackAverage).toFixed(1)}</p><p className="text-[9px] text-[#77746c]">{feedbackCount} approved reviews</p></div></div>
      <div className="max-h-[720px] divide-y divide-black/5 overflow-y-auto">
        {feedback.map((item) => {
          const customer = Array.isArray(item.customers) ? item.customers[0] : item.customers;
          const appointment = Array.isArray(item.appointments) ? item.appointments[0] : item.appointments;
          return <div key={item.id} className="p-5">
            <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-medium">{customer?.full_name ?? "Customer"} <span className="text-[9px] font-normal text-[#89877f]">· {appointment?.status ?? "appointment status unavailable"}</span></p><p className="mt-1 flex items-center gap-1 text-[#a7864b]">{Array.from({ length: item.rating }, (_, index) => <Star key={index} size={12} fill="currentColor" />)}</p></div><button disabled={busy} onClick={() => moderate(item)} className="shrink-0 border border-[#c9a96e]/50 px-3 py-2 text-[9px] uppercase tracking-wider text-[#705b36] disabled:opacity-50">{item.private ? "Approve" : "Hide review"}</button></div>
            <p className="mt-3 text-xs leading-5 text-[#5f5d57]">{item.comments || "No overall comment supplied."}</p>
            {item.staff_comments && <p className="mt-2 text-[10px] leading-4 text-[#77746c]">Staff: {item.staff_comments}</p>}
            {item.hygiene_comments && <p className="mt-1 text-[10px] leading-4 text-[#77746c]">Hygiene: {item.hygiene_comments}</p>}
            <p className={`mt-3 text-[9px] uppercase tracking-wider ${item.private ? "text-amber-700" : "text-green-700"}`}>{item.private ? "Private · not public" : "Approved · public review"}{item.flagged_for_review ? " · owner review flagged" : ""}</p>
          </div>;
        })}
        {feedback.length === 0 && <p className="p-8 text-center text-xs text-[#77746c]">No completed-appointment feedback has been submitted.</p>}
      </div>
    </article>
    {(error || notice) && <div className="xl:col-span-2">{error && <p role="alert" className="text-xs text-red-700">{error}</p>}{notice && <p role="status" className="text-xs text-green-700">{notice}</p>}</div>}
  </section>;
}
