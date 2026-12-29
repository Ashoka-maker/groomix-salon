"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Clock3, LoaderCircle, MapPin, MessageCircle, Phone, RefreshCw, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { getSalonDate, isSalonDateClosed, isWithinSalonHours } from "@/lib/salon-hours";

type SalonService = {
  name: string;
  slug: string;
  description: string;
  price_paise: number;
  duration_minutes: number;
  category: string;
};

type BookingDraft = {
  fullName: string;
  phone: string;
  serviceSlug: string;
  date: string;
  time: string;
  contactConsent: boolean;
  customRequest?: boolean;
  customServiceName?: string;
  customRequirements?: string;
};

type AppointmentStatus = "requested" | "confirmed" | "checked_in" | "in_service" | "completed" | "cancelled" | "rejected" | "no_show";

type BookingConfirmation = {
  appointmentId: string;
  status: AppointmentStatus;
  serviceName: string;
  pricePaise: number;
  fullName: string;
  phone: string;
  date: string;
  time: string;
  whatsappHref: string;
  whatsappOpened: boolean;
};

const appointmentStatusValues = new Set<string>([
  "requested",
  "confirmed",
  "checked_in",
  "in_service",
  "completed",
  "cancelled",
  "rejected",
  "no_show"
]);

function isAppointmentStatus(value: unknown): value is AppointmentStatus {
  return typeof value === "string" && appointmentStatusValues.has(value);
}

function appointmentStatusLabel(status: AppointmentStatus) {
  const labels: Record<AppointmentStatus, string> = {
    requested: "Pending owner confirmation",
    confirmed: "Confirmed",
    checked_in: "Checked in",
    in_service: "In service",
    completed: "Completed",
    cancelled: "Cancelled",
    rejected: "Rejected",
    no_show: "No-show"
  };
  return labels[status];
}

const draftStorageKey = "groomix-booking-draft";
const salonWhatsAppHref = `https://wa.me/919663427720?${new URLSearchParams({
  text: "Hello GROOMIX, I need help checking appointment availability."
})}`;

const timeLabelFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});

const timeValueFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

const inputClassName = "mt-2 min-h-12 w-full min-w-0 rounded-sm border border-[#c9c2b5] bg-white px-4 py-3 text-base text-[#191917] placeholder:text-[#77746c] outline-none transition focus:border-[#9b793e] focus:ring-2 focus:ring-[#c9a96e]/40 disabled:cursor-not-allowed disabled:bg-[#eeece6] disabled:text-[#77746c]";

function formatPrice(pricePaise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(pricePaise / 100);
}

function normalizeIndianPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits.slice(0, 10);
}

function isBookingDraft(value: unknown): value is BookingDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Partial<BookingDraft>;
  return typeof draft.fullName === "string" &&
    typeof draft.phone === "string" &&
    typeof draft.serviceSlug === "string" &&
    typeof draft.date === "string" &&
    typeof draft.time === "string" &&
    typeof draft.contactConsent === "boolean" &&
    (draft.customRequest === undefined || typeof draft.customRequest === "boolean") &&
    (draft.customServiceName === undefined || typeof draft.customServiceName === "string") &&
    (draft.customRequirements === undefined || typeof draft.customRequirements === "string");
}

export function BookingExperience({
  initialServiceSlug,
  initialDate,
  initialTime,
  initialCustomRequest,
  isAuthenticatedCustomer
}: {
  initialServiceSlug: string;
  initialDate: string;
  initialTime: string;
  initialCustomRequest: boolean;
  isAuthenticatedCustomer: boolean;
}) {
  const [services, setServices] = useState<SalonService[]>([]);
  const [servicesBusy, setServicesBusy] = useState(true);
  const [servicesError, setServicesError] = useState("");
  const [serviceSlug, setServiceSlug] = useState(initialServiceSlug);
  const [isCustomRequest, setIsCustomRequest] = useState(initialCustomRequest);
  const [customServiceName, setCustomServiceName] = useState("");
  const [customRequirements, setCustomRequirements] = useState("");
  const [customRequestBusy, setCustomRequestBusy] = useState(false);
  const [customRequestError, setCustomRequestError] = useState("");
  const [customRequestNotice, setCustomRequestNotice] = useState("");
  const [customRequestWhatsAppHref, setCustomRequestWhatsAppHref] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(initialDate);
  const [minimumDate, setMinimumDate] = useState("");
  const [maximumDate, setMaximumDate] = useState("");
  const [slots, setSlots] = useState<string[]>([]);
  const [selectedTime, setSelectedTime] = useState(initialTime);
  const [selectedSlotValue, setSelectedSlotValue] = useState("");
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityRetry, setAvailabilityRetry] = useState(0);
  const [contactConsent, setContactConsent] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingSaved, setBookingSaved] = useState(false);
  const [bookingError, setBookingError] = useState("");
  const [draftError, setDraftError] = useState("");
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(null);
  const bookingSubmitLock = useRef(false);
  const bookingRequestRef = useRef<{ fingerprint: string; requestId: string } | null>(null);

  const selectedService = services.find((item) => item.slug === serviceSlug);
  const selectedSlot = slots.find((slot) => slot === selectedSlotValue);
  const canSubmit = Boolean(
    selectedService &&
    fullName.trim().length >= 2 &&
    /^[6-9][0-9]{9}$/.test(phone.trim()) &&
    date &&
    selectedSlot &&
    contactConsent &&
    !bookingBusy &&
    !bookingSaved
  );
  const bookingRequirements = [
    !selectedService && "Choose a service.",
    !date || isSalonDateClosed(date) ? "Choose an open appointment date." : null,
    !selectedSlot && !availabilityBusy && "Choose an available time.",
    fullName.trim().length < 2 && "Enter your full name.",
    !/^[6-9][0-9]{9}$/.test(phone.trim()) && "Enter a valid 10-digit Indian mobile number.",
    !contactConsent && "Accept appointment contact consent."
  ].filter((requirement): requirement is string => Boolean(requirement));

  useEffect(() => {
    const today = getSalonDate();
    setMinimumDate(today);
    setMaximumDate(getSalonDate(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)));
    setDate(initialDate || today);
    setSelectedTime(initialTime);

    try {
      const storedDraft = sessionStorage.getItem(draftStorageKey);
      if (storedDraft) {
        const parsed: unknown = JSON.parse(storedDraft);
        if (isBookingDraft(parsed)) {
          setFullName(parsed.fullName);
          setPhone(parsed.phone);
          setServiceSlug(parsed.serviceSlug || initialServiceSlug);
          setDate(parsed.date || today);
          setSelectedTime(parsed.time);
          setContactConsent(parsed.contactConsent);
          setIsCustomRequest(parsed.customRequest ?? initialCustomRequest);
          setCustomServiceName(parsed.customServiceName ?? "");
          setCustomRequirements(parsed.customRequirements ?? "");
        }
        sessionStorage.removeItem(draftStorageKey);
      }
    } catch {
      setDraftError("Your saved booking details could not be restored. Please review the form before continuing.");
    }
  }, [initialCustomRequest, initialDate, initialServiceSlug, initialTime]);

  useEffect(() => {
    const controller = new AbortController();
    setServicesBusy(true);
    fetch("/api/appointments", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "The live service menu could not be loaded.");
        if (!Array.isArray(result.services)) throw new Error("The service menu returned an invalid response.");
        return result.services as SalonService[];
      })
      .then((liveServices) => {
        setServices(liveServices);
        setServiceSlug((current) => {
          if (liveServices.some((item) => item.slug === current)) return current;
          if (liveServices.some((item) => item.slug === initialServiceSlug)) return initialServiceSlug;
          return liveServices[0]?.slug ?? "";
        });
        setServicesError("");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setServicesError(error instanceof Error ? error.message : "The live service menu could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setServicesBusy(false);
      });
    return () => controller.abort();
  }, [initialServiceSlug]);

  useEffect(() => {
    const controller = new AbortController();
    if (!serviceSlug || !date || isSalonDateClosed(date)) {
      setSlots([]);
      setAvailabilityError("");
      setAvailabilityBusy(false);
      return () => controller.abort();
    }

    setSlots([]);
    setAvailabilityBusy(true);
    setAvailabilityError("");
    const query = new URLSearchParams({ serviceSlug, date });
    fetch(`/api/appointments/availability?${query}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error("availability-unavailable");
        if (!Array.isArray(result.slots) || !result.slots.every((slot: unknown) => typeof slot === "string")) {
          throw new Error("availability-invalid-response");
        }
        return result.slots as string[];
      })
      .then(setSlots)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setSlots([]);
        setSelectedSlotValue("");
        setAvailabilityError("We couldn’t check appointment times right now. Please try again or contact the salon.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setAvailabilityBusy(false);
      });
    return () => controller.abort();
  }, [availabilityRetry, date, serviceSlug]);

  useEffect(() => {
    if (!selectedTime) {
      setSelectedSlotValue("");
      return;
    }
    const matchingSlot = slots.find((slot) => timeValueFormatter.format(new Date(slot)) === selectedTime);
    setSelectedSlotValue(matchingSlot ?? "");
  }, [selectedTime, slots]);


  async function submitCustomRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCustomRequestError("");
    setCustomRequestNotice("");
    setCustomRequestWhatsAppHref("");
    if (!/^[6-9][0-9]{9}$/.test(phone.trim())) {
      setCustomRequestError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    const whatsappWindow = window.open("about:blank", "_blank");
    setCustomRequestBusy(true);
    try {
      const response = await fetch("/api/customer/custom-service-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceName: customServiceName,
          requirements: customRequirements,
          contactName: fullName,
          contactPhone: phone.trim()
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Your custom service request could not be sent.");
      if (result.status !== "pending" || typeof result.requestId !== "string") {
        throw new Error("The salon did not confirm that your custom request was recorded.");
      }
      const message = [
        "✨ *GROOMIX – MEN'S GROOMING STUDIO* ✨",
        "",
        "Hello! 👋",
        "",
        "I would like to request a custom grooming service.",
        "",
        "━━━━━━━━━━━━━━━━━━",
        "📋 *CUSTOM SERVICE REQUEST*",
        "━━━━━━━━━━━━━━━━━━",
        "",
        `👤 *Customer:* ${fullName.trim()}`,
        `📱 *Mobile:* +91 ${phone.trim()}`,
        "",
        `✂️ *Requested service:* ${customServiceName.trim()}`,
        `📝 *Requirements:* ${customRequirements.trim()}`,
        "",
        `🔖 *Request Reference:* ${result.requestId}`,
        "",
        "📌 This request is pending owner review. It is not an appointment, and no price or duration has been set.",
        "Please review the request and contact me to discuss approval.",
        "",
        "*GROOMIX – Look Sharp. Feel Confident.*"
      ].join("\n");
      const whatsappHref = `https://wa.me/919663427720?${new URLSearchParams({ text: message })}`;
      setCustomRequestWhatsAppHref(whatsappHref);
      setCustomRequestNotice(`${result.message} Request reference: ${result.requestId}.`);
      if (whatsappWindow) {
        try {
          whatsappWindow.opener = null;
          whatsappWindow.location.href = whatsappHref;
        } catch {
          whatsappWindow.close();
        }
      }
      try {
        sessionStorage.removeItem(draftStorageKey);
      } catch {
        setCustomRequestNotice(`${result.message} Its temporary draft could not be cleared from this browser.`);
      }
    } catch (error) {
      whatsappWindow?.close();
      setCustomRequestError(error instanceof Error ? error.message : "Your custom service request could not be sent.");
    } finally {
      setCustomRequestBusy(false);
    }
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBookingError("");
    if (!selectedService || !selectedSlot || isSalonDateClosed(date)) {
      setBookingError("Choose an active service, an open date, and an available time.");
      return;
    }

    const startsAt = new Date(selectedSlot);
    if (startsAt <= new Date() || !isWithinSalonHours(startsAt, selectedService.duration_minutes)) {
      setBookingError("That time is no longer valid. Choose another available time.");
      return;
    }

    if (bookingSubmitLock.current) return;
    bookingSubmitLock.current = true;
    const fingerprint = JSON.stringify({
      fullName: fullName.trim(),
      phone: phone.trim(),
      serviceSlug,
      startsAt: startsAt.toISOString()
    });
    try {
      if (bookingRequestRef.current?.fingerprint !== fingerprint) {
        bookingRequestRef.current = { fingerprint, requestId: crypto.randomUUID() };
      }
    } catch {
      bookingSubmitLock.current = false;
      setBookingError("Your browser could not prepare a secure request reference. Refresh the page and try again.");
      return;
    }
    const requestId = bookingRequestRef.current.requestId;
    const whatsappWindow = window.open("about:blank", "_blank");
    setBookingBusy(true);
    try {
      const response = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          phone: phone.trim(),
          serviceSlug,
          startsAt: startsAt.toISOString(),
          contactConsent,
          requestId
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Your appointment request could not be placed.");
      if (typeof result.appointmentId !== "string") {
        throw new Error("The salon did not return a saved appointment reference.");
      }
      if (!isAppointmentStatus(result.status)) {
        throw new Error(`Your booking was saved with reference ${result.appointmentId}, but its current status could not be verified. Please retry the same request.`);
      }
      if (!result.booking ||
        result.booking.fullName !== fullName.trim() ||
        result.booking.phone !== phone.trim() ||
        typeof result.booking.serviceName !== "string" ||
        typeof result.booking.pricePaise !== "number") {
        throw new Error("The salon saved the request but returned incomplete booking details. Contact the salon before retrying.");
      }

      const dateLabel = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      }).format(startsAt);
      const timeLabel = timeLabelFormatter.format(startsAt);
      const message = [
        "✨ *GROOMIX – MEN'S GROOMING STUDIO* ✨",
        "",
        "Hello! 👋",
        "",
        "A new appointment booking request has been submitted through our website.",
        "",
        "━━━━━━━━━━━━━━━━━━",
        "📋 *BOOKING DETAILS*",
        "━━━━━━━━━━━━━━━━━━",
        "",
        `👤 *Customer:* ${result.booking.fullName}`,
        `📱 *Mobile:* ${result.booking.phone}`,
        "",
        `✂️ *Service:* ${result.booking.serviceName}`,
        `💰 *Price:* ${formatPrice(result.booking.pricePaise)}`,
        "",
        `📅 *Date:* ${dateLabel}`,
        `⏰ *Time:* ${timeLabel} IST`,
        "",
        "🔖 *Booking Reference:*",
        result.appointmentId,
        "",
        "━━━━━━━━━━━━━━━━━━",
        "",
        "🙏 Thank you for choosing GROOMIX!",
        "",
        "We appreciate your trust in us. We look forward to giving you a great grooming experience.",
        "",
        "📌 *Action Required:* Please review this booking request and contact the customer to confirm the appointment.",
        "",
        "*GROOMIX – Look Sharp. Feel Confident.*"
      ].join("\n");
      const whatsappHref = `https://wa.me/919663427720?${new URLSearchParams({ text: message })}`;
      let whatsappOpened = false;
      if (result.status === "requested") {
        if (whatsappWindow) {
          try {
            whatsappWindow.opener = null;
            whatsappWindow.location.href = whatsappHref;
            whatsappOpened = true;
          } catch {
            whatsappWindow.close();
          }
        }
      } else {
        whatsappWindow?.close();
      }

      setConfirmation({
        appointmentId: result.appointmentId,
        status: result.status,
        serviceName: result.booking.serviceName,
        pricePaise: result.booking.pricePaise,
        fullName: result.booking.fullName,
        phone: result.booking.phone,
        date: dateLabel,
        time: timeLabel,
        whatsappHref,
        whatsappOpened
      });
      setBookingSaved(true);
      try {
        sessionStorage.removeItem(draftStorageKey);
      } catch {
        setDraftError("Your appointment request was saved, but its temporary draft could not be cleared from this browser.");
      }
    } catch (error) {
      whatsappWindow?.close();
      setBookingError(error instanceof Error ? error.message : "Your appointment request could not be placed.");
    } finally {
      setBookingBusy(false);
      bookingSubmitLock.current = false;
    }
  }

  return (
    <main className="min-h-screen overflow-x-clip bg-[#111110] text-[#f7f4ed]">
      <header className="border-b border-white/10 bg-[#171716]">
        <div className="mx-auto flex min-h-[68px] max-w-7xl items-center justify-between gap-3 px-3 py-3 sm:min-h-[76px] sm:gap-4 sm:px-6 lg:px-8">
          <Link href="/" aria-label="GROOMIX home">
            <BrandLogo tone="light" className="h-[34px] w-[150px] min-[390px]:h-[38px] min-[390px]:w-[170px] sm:h-[44px] sm:w-[200px]" />
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm border border-white/25 px-2 text-[11px] font-semibold text-white transition hover:border-[#c9a96e] hover:text-[#e1c98e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c9a96e] sm:gap-2 sm:px-4 sm:text-xs"
          >
            <ArrowLeft size={16} /> <span className="hidden sm:inline">Back to home</span><span className="sm:hidden">Close</span>
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8 lg:py-14">
        <div className="mx-auto max-w-3xl text-center">
          <p className="eyebrow">Your GROOMIX visit</p>
          <h1 className="serif mt-3 text-3xl leading-tight text-white min-[390px]:text-4xl sm:text-5xl lg:text-6xl">Book your appointment.</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-white/70 sm:text-base">
            Choose a service and an available time. The salon will confirm your request.
          </p>
        </div>

        <div className="mx-auto mt-8 grid max-w-6xl gap-6 lg:mt-12 lg:grid-cols-[minmax(0,1.55fr)_minmax(280px,.8fr)] lg:items-start lg:gap-8">
          <form onSubmit={isCustomRequest ? submitCustomRequest : submitBooking} className="min-w-0 space-y-5">
            <section aria-labelledby="service-heading" className="scroll-mt-6 rounded-sm border border-black/5 bg-[#f7f5ef] p-4 text-[#191917] shadow-xl sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#191917] text-sm font-semibold text-[#e1c98e]">1</span>
                <div className="min-w-0">
                  <h2 id="service-heading" className="serif text-2xl sm:text-3xl">Choose your service</h2>
                  <p className="mt-1 text-sm text-[#625f58]">Live, active services with owner-approved prices.</p>
                </div>
              </div>

              {servicesBusy ? (
                <p role="status" className="mt-5 flex items-center gap-2 text-sm text-[#625f58]"><LoaderCircle size={17} className="animate-spin" /> Loading approved services…</p>
              ) : servicesError ? (
                <p role="alert" className="mt-5 rounded-sm border border-red-300 bg-red-50 p-3 text-sm text-red-800">{servicesError}</p>
              ) : services.length ? (
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  {services.map((item) => {
                    const selected = item.slug === serviceSlug;
                    return (
                      <button
                        key={item.slug}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setServiceSlug(item.slug);
                          setSelectedTime("");
                          setSelectedSlotValue("");
                          setIsCustomRequest(false);
                        }}
                        className={`min-h-[112px] min-w-0 rounded-sm border p-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9b793e] sm:p-4 ${
                          selected
                            ? "border-[#9b793e] bg-[#efe6d3] ring-2 ring-[#c9a96e]/40"
                            : "border-[#d6d0c4] bg-white hover:border-[#ad905b]"
                        }`}
                      >
                        <span className="flex items-start justify-between gap-3">
                          <span className="min-w-0">
                            <span className="block break-words font-semibold text-[#191917]">{item.name}</span>
                            <span className="mt-1 block text-xs text-[#625f58]">{item.category} · {item.duration_minutes} min</span>
                          </span>
                          {selected && <Check aria-hidden="true" size={17} className="shrink-0 text-[#765c2d]" />}
                        </span>
                        <span className="mt-3 block font-semibold text-[#765c2d]">{formatPrice(item.price_paise)}</span>
                        {item.description && <span className="mt-1 block break-words text-xs leading-5 text-[#625f58]">{item.description}</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-5 rounded-sm border border-[#d6d0c4] bg-white p-4 text-sm text-[#625f58]">No bookable services are available right now. Please contact the salon.</p>
              )}
              <button
                type="button"
                aria-pressed={isCustomRequest}
                onClick={() => {
                  setIsCustomRequest((current) => !current);
                  setCustomRequestError("");
                  setCustomRequestNotice("");
                  setCustomRequestWhatsAppHref("");
                }}
                className={`mt-4 min-h-11 w-full rounded-sm border px-4 py-3 text-left text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9b793e] ${
                  isCustomRequest ? "border-[#9b793e] bg-[#efe6d3] text-[#302e29]" : "border-dashed border-[#ad905b] bg-white text-[#705b36] hover:bg-[#f8f4eb]"
                }`}
              >
                {isCustomRequest ? "Selected: Request a custom service" : "Looking for something different? Request a Custom Service"}
              </button>
            </section>

            {isCustomRequest ? <section aria-labelledby="custom-service-heading" className="scroll-mt-6 space-y-4 rounded-sm border border-black/5 bg-[#f7f5ef] p-4 text-[#191917] shadow-xl sm:p-6">
              <div>
                <h2 id="custom-service-heading" className="serif text-2xl sm:text-3xl">Request a custom service</h2>
                <p className="mt-2 text-sm leading-6 text-[#625f58]">Tell us what you have in mind. The salon owner will review it and confirm any price and duration with you before a booking can be made.</p>
              </div>
              <label htmlFor="custom-service-name" className="block text-sm font-semibold text-[#302e29]">
                Service you want
                <input id="custom-service-name" required minLength={2} maxLength={120} value={customServiceName} onChange={(event) => setCustomServiceName(event.target.value)} placeholder="Describe the service" className={inputClassName} />
              </label>
              <label htmlFor="custom-service-requirements" className="block text-sm font-semibold text-[#302e29]">
                Your requirements
                <textarea id="custom-service-requirements" required minLength={10} maxLength={2000} rows={4} value={customRequirements} onChange={(event) => setCustomRequirements(event.target.value)} placeholder="Share details that will help the owner review your request" className={inputClassName} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label htmlFor="custom-contact-name" className="block text-sm font-semibold text-[#302e29]">
                  Contact name
                  <input id="custom-contact-name" required minLength={2} maxLength={120} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Your name" className={inputClassName} />
                </label>
                <label htmlFor="custom-contact-phone" className="block text-sm font-semibold text-[#302e29]">
                  Mobile number
                  <input id="custom-contact-phone" type="tel" required inputMode="numeric" pattern="[6-9][0-9]{9}" autoComplete="tel" value={phone} onChange={(event) => setPhone(normalizeIndianPhone(event.target.value))} placeholder="10-digit Indian mobile" className={inputClassName} />
                </label>
              </div>
              <p className="rounded-sm border border-[#d6d0c4] bg-white px-4 py-3 text-sm leading-5 text-[#302e29]">No sign-in, registration, email or OTP is required. The owner will review your request before discussing a price, duration or appointment.</p>
              {customRequestError && <p role="alert" className="rounded-sm border border-red-300 bg-red-50 p-3 text-sm text-red-800">{customRequestError}</p>}
              {customRequestNotice && <>
                <p role="status" className="rounded-sm border border-green-300 bg-green-50 p-3 text-sm leading-5 text-green-900">{customRequestNotice} The request is not an appointment and has no price or duration until approved. Send the WhatsApp message yourself to notify the salon.</p>
                {customRequestWhatsAppHref && <a href={customRequestWhatsAppHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-full items-center justify-center rounded-sm bg-[#168b57] px-4 py-3 text-sm font-semibold text-white hover:bg-[#117548]">Open WhatsApp and press Send</a>}
              </>}
              <button type="submit" disabled={customRequestBusy || Boolean(customRequestNotice)} className="flex min-h-14 w-full items-center justify-center gap-3 rounded-sm bg-[#c9a96e] px-5 py-4 text-sm font-bold uppercase tracking-[.12em] text-[#171613] transition hover:bg-[#e1c98e] disabled:cursor-not-allowed disabled:opacity-60">
                {customRequestBusy ? <><LoaderCircle size={18} className="animate-spin" /> Sending request…</> : <>Send for owner review <ArrowRight size={18} /></>}
              </button>
            </section> : <>
            <section aria-labelledby="schedule-heading" className="scroll-mt-6 rounded-sm border border-black/5 bg-[#f7f5ef] p-4 text-[#191917] shadow-xl sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#191917] text-sm font-semibold text-[#e1c98e]">2</span>
                <div className="min-w-0">
                  <h2 id="schedule-heading" className="serif text-2xl sm:text-3xl">Choose a date & time</h2>
                  <p className="mt-1 text-sm text-[#625f58]">Wednesday–Monday, 6:00 AM–9:00 PM. Tuesday is closed.</p>
                </div>
              </div>

              <label htmlFor="booking-date" className="mt-5 block text-sm font-semibold text-[#302e29]">
                Appointment date
                <input
                  id="booking-date"
                  type="date"
                  required
                  min={minimumDate}
                  max={maximumDate}
                  value={date}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setSelectedTime("");
                    setSelectedSlotValue("");
                    setBookingError("");
                  }}
                  className={inputClassName}
                />
              </label>
              {date && isSalonDateClosed(date) && <p role="alert" className="mt-2 text-sm font-medium text-red-700">The salon is closed on Tuesdays. Please choose another date.</p>}

              <div className="mt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#302e29]">Available start times</h3>
                  <span className="text-xs text-[#625f58]">30-minute intervals · India time</span>
                </div>
                {availabilityBusy ? (
                  <p role="status" className="mt-3 flex items-center gap-2 text-sm text-[#625f58]"><LoaderCircle size={17} className="animate-spin" /> Checking live salon availability…</p>
                ) : availabilityError ? (
                  <div className="mt-3 rounded-sm border border-red-300 bg-red-50 p-4 text-sm text-red-800">
                    <p role="alert">{availabilityError}</p>
                    <button
                      type="button"
                      onClick={() => setAvailabilityRetry((attempt) => attempt + 1)}
                      className="mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border border-[#9b793e] px-4 py-2 text-xs font-semibold text-[#302e29] hover:bg-[#f5f0e5]"
                    >
                      <RefreshCw size={14} /> Try checking again
                    </button>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                      <a href="tel:+919663427720" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium text-[#302e29] underline underline-offset-4">
                        <Phone size={14} /> Call the salon
                      </a>
                      <a href={salonWhatsAppHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium text-[#302e29] underline underline-offset-4">
                        <MessageCircle size={14} /> WhatsApp the salon
                      </a>
                    </div>
                  </div>
                ) : date && isSalonDateClosed(date) ? (
                  <p className="mt-3 text-sm text-[#625f58]">Choose an open day to view available times.</p>
                ) : slots.length ? (
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {slots.map((slot) => {
                      const slotDate = new Date(slot);
                      const time = timeValueFormatter.format(slotDate);
                      const selected = selectedSlotValue === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setSelectedTime(time);
                            setSelectedSlotValue(slot);
                            setBookingError("");
                          }}
                          className={`min-h-11 min-w-0 rounded-sm border px-2 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9b793e] ${
                            selected
                              ? "border-[#191917] bg-[#191917] text-white"
                              : "border-[#c9c2b5] bg-white text-[#302e29] hover:border-[#9b793e] hover:bg-[#efe6d3]"
                          }`}
                        >{timeLabelFormatter.format(slotDate)}</button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 rounded-sm border border-[#d6d0c4] bg-white p-3 text-sm text-[#625f58]">
                    {date ? "No available times for this date. Try another day." : "Choose a date to check availability."}
                  </p>
                )}
              </div>
            </section>

            <section aria-labelledby="details-heading" className="scroll-mt-6 rounded-sm border border-black/5 bg-[#f7f5ef] p-4 text-[#191917] shadow-xl sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#191917] text-sm font-semibold text-[#e1c98e]">3</span>
                <div className="min-w-0">
                  <h2 id="details-heading" className="serif text-2xl sm:text-3xl">Your details</h2>
                  <p className="mt-1 text-sm text-[#625f58]">Enter your name and mobile number so the salon can follow up.</p>
                </div>
              </div>

              <div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">
                <label htmlFor="booking-name" className="block text-sm font-semibold text-[#302e29]">
                  Full name
                  <input
                    id="booking-name"
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={120}
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder="How should we greet you?"
                    className={inputClassName}
                  />
                </label>
                <label htmlFor="booking-phone" className="block text-sm font-semibold text-[#302e29]">
                  Mobile number
                  <input
                    id="booking-phone"
                    autoComplete="tel"
                    type="tel"
                    required
                    inputMode="numeric"
                    pattern="[6-9][0-9]{9}"
                    value={phone}
                    onChange={(event) => setPhone(normalizeIndianPhone(event.target.value))}
                    placeholder="10-digit Indian mobile"
                    className={inputClassName}
                  />
                </label>
              </div>

              <label className="mt-4 flex min-h-12 items-start gap-3 rounded-sm border border-[#d6d0c4] bg-white p-3 text-sm leading-5 text-[#302e29]">
                <input
                  type="checkbox"
                  required
                  checked={contactConsent}
                  onChange={(event) => setContactConsent(event.target.checked)}
                  className="mt-1 h-5 w-5 shrink-0 accent-[#9b793e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9b793e]"
                />
                <span>I consent to the salon contacting me about this appointment. This is not marketing consent.</span>
              </label>
            </section>

            {(bookingError || draftError) && (
              <div
                role="alert"
                className={`rounded-sm border p-4 text-sm leading-5 ${
                  confirmation && !bookingError
                    ? "border-amber-300 bg-amber-50 text-amber-900"
                    : "border-red-300 bg-red-50 text-red-800"
                }`}
              >
                {bookingError || draftError}
              </div>
            )}

            {!canSubmit && !bookingBusy && !bookingSaved && !isCustomRequest && (
              <p aria-live="polite" className="text-center text-xs leading-5 text-white/70">
                {availabilityBusy && !selectedSlot ? "Checking available times…" : bookingRequirements.join(" ")}
              </p>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className="flex min-h-14 w-full items-center justify-center gap-3 rounded-sm bg-[#c9a96e] px-5 py-4 text-sm font-bold uppercase tracking-[.12em] text-[#171613] transition hover:bg-[#e1c98e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:bg-[#77736a] disabled:text-white/80"
            >
              {bookingBusy ? <><LoaderCircle size={18} className="animate-spin" /> Sending request…</> : <>Request appointment <ArrowRight size={18} /></>}
            </button>
            <p className="text-center text-xs leading-5 text-white/65">No payment is taken online. Your request is not confirmed until the salon approves it.</p>
            </>}
          </form>

          <aside className="min-w-0 space-y-4 lg:sticky lg:top-6">
            <section className="rounded-sm border border-[#c9a96e]/35 bg-[#1b1b19] p-5 sm:p-6">
              <p className="eyebrow">{isCustomRequest ? "Custom service request" : "Your appointment"}</p>
              <h2 className="serif mt-3 text-3xl text-white">{isCustomRequest ? "Tell us what you have in mind." : "A little time for you."}</h2>
              <div className="mt-5 space-y-4 border-t border-white/10 pt-5 text-sm">
                {!isCustomRequest && <div className="flex items-start gap-3 text-white/80">
                  <Clock3 size={18} className="mt-0.5 shrink-0 text-[#d8bd8b]" />
                  <p>Wednesday–Monday<br />6:00 AM–9:00 PM IST<br />Tuesday closed</p>
                </div>}
                <div className="flex items-start gap-3 text-white/80">
                  <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[#d8bd8b]" />
                  <p>{isCustomRequest ? "The owner will review your request and approve the scope, price and duration before any booking." : "One appointment at a time across the salon. Live times update as availability changes."}</p>
                </div>
                <div className="flex items-start gap-3 text-white/80">
                  <MapPin size={18} className="mt-0.5 shrink-0 text-[#d8bd8b]" />
                  <p>Hyderabad, India<br />Address details to be confirmed.</p>
                </div>
              </div>
            </section>

            {customRequestNotice ? (
              <section aria-live="polite" className="rounded-sm border border-green-300 bg-green-50 p-5 text-[#173b25] sm:p-6">
                <Check size={24} className="text-green-700" />
                <h2 className="serif mt-3 text-2xl">Request sent for review.</h2>
                <p className="mt-2 text-sm leading-5">Your request is saved and pending owner review. No appointment was created, and no price or duration has been set. You must send the WhatsApp message yourself to notify the salon.</p>
                {customRequestWhatsAppHref && <a href={customRequestWhatsAppHref} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-sm bg-[#168b57] px-4 py-3 text-sm font-semibold text-white hover:bg-[#117548]">Open WhatsApp and press Send</a>}
              </section>
            ) : confirmation ? (
              <section aria-live="polite" className="rounded-sm border border-green-300 bg-green-50 p-5 text-[#173b25] sm:p-6">
                <Check size={24} className="text-green-700" />
                <h2 className="serif mt-3 text-2xl">
                  {confirmation.status === "requested" ? "Request received." : appointmentStatusLabel(confirmation.status)}
                </h2>
                {confirmation.status === "requested" ? (
                  <p className="mt-2 text-sm leading-5">Your appointment request is saved and waiting for salon confirmation. To notify the salon, review the prefilled WhatsApp message and press Send. It has not been sent automatically.</p>
                ) : (
                  <p className="mt-2 text-sm leading-5">This request reference was not submitted again. The current booking status shown above was retrieved from the salon record.</p>
                )}
                <dl className="mt-4 space-y-2 border-t border-green-200 pt-4 text-sm">
                  <div><dt className="inline font-semibold">Customer: </dt><dd className="inline">{confirmation.fullName} · +91 {confirmation.phone}</dd></div>
                  <div><dt className="inline font-semibold">Service: </dt><dd className="inline">{confirmation.serviceName}</dd></div>
                  <div><dt className="inline font-semibold">Price: </dt><dd className="inline">{formatPrice(confirmation.pricePaise)}</dd></div>
                  <div><dt className="inline font-semibold">Date: </dt><dd className="inline">{confirmation.date}</dd></div>
                  <div><dt className="inline font-semibold">Time: </dt><dd className="inline">{confirmation.time} IST</dd></div>
                  <div className="break-all"><dt className="inline font-semibold">Reference: </dt><dd className="inline">{confirmation.appointmentId}</dd></div>
                </dl>
                {confirmation.status === "requested" && <>
                  {!confirmation.whatsappOpened && <p role="status" className="mt-3 text-xs leading-5 text-amber-800">WhatsApp could not be opened automatically. Use the button below to continue.</p>}
                  <a href={confirmation.whatsappHref} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-sm bg-[#168b57] px-4 py-3 text-sm font-semibold text-white hover:bg-[#117548]">
                    Open WhatsApp and press Send
                  </a>
                </>}
                {isAuthenticatedCustomer && <Link href="/customer" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-sm bg-[#191917] px-4 py-3 text-sm font-semibold text-white hover:bg-[#35332e]">
                  View my appointments
                </Link>}
              </section>
            ) : (
              <section className="rounded-sm border border-white/10 bg-white/[.04] p-5 text-sm leading-6 text-white/70">
                <p className="font-semibold text-white">{isCustomRequest ? "Owner review comes first." : "What happens next?"}</p>
                <p className="mt-2">{isCustomRequest ? "Custom requests do not become appointments automatically. The owner must review and approve a price and duration with you first." : "The salon reviews your request and confirms the appointment. You can follow its status from your customer account."}</p>
              </section>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}
