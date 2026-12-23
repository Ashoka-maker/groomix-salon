"use client";

import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, Clock3, Instagram, Mail, MapPin,
  Menu, Phone, Scissors, ShieldCheck, Sparkles, Star, UserRound, X
} from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { getSalonDate, isSalonDateClosed, isWithinSalonHours } from "@/lib/salon-hours";

type SalonService = {
  name: string;
  slug: string;
  detail: string;
  price: string;
  duration: number;
  category: string;
};
type PublicReview = { rating: number; comments: string; customer_name: string; created_at: string };
type BookingConfirmation = {
  reference: string;
  serviceName: string;
  date: string;
  time: string;
  status: string;
};
const salonTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});
const salonTimeValueFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});
const serviceCategories = [
  { title: "Haircuts", categories: ["Haircuts"], image: "photo-1621605815971-fbc98d665033" },
  { title: "Beard styling & shaving", categories: ["Beard styling", "Shaving"], image: "photo-1622286342621-4bd786c2447c" },
  { title: "Facials & skincare", categories: ["Facials", "Skincare"], image: "photo-1622296089863-eb7fc530daa8" },
  { title: "Hair spa & treatments", categories: ["Hair spa", "Hair treatments", "Head massage"], image: "photo-1503951914875-452162b0f3f1" },
  { title: "Hair colouring", categories: ["Hair colouring"], image: "photo-1599351431202-1e0f0137899a" },
  { title: "Grooming packages", categories: ["Grooming packages"], image: "photo-1593702288056-f2ecf4c10a94" }
];
const looks = [
  { name: "The Textured Crop", category: "HAIR / 01", photo: "photo-1621605815971-fbc98d665033" },
  { name: "The Modern Classic", category: "HAIR / 02", photo: "photo-1503951914875-452162b0f3f1" },
  { name: "The Clean Fade", category: "HAIR / 03", photo: "photo-1599351431202-1e0f0137899a" },
  { name: "The Short Boxed Beard", category: "BEARD / 01", photo: "photo-1622286342621-4bd786c2447c" },
  { name: "Clean Contours", category: "BEARD / 02", photo: "photo-1621605815971-fbc98d665033" },
  { name: "The Natural Full Beard", category: "BEARD / 03", photo: "photo-1503951914875-452162b0f3f1" }
];

export default function Home() {
  const [services, setServices] = useState<SalonService[]>([]);
  const [servicesLive, setServicesLive] = useState(false);
  const [servicesError, setServicesError] = useState("");
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [reviewAverage, setReviewAverage] = useState<number | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [service, setService] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string[] | null>(null);
  const [showAllServices, setShowAllServices] = useState(false);
  const [bookingConfirmation, setBookingConfirmation] = useState<BookingConfirmation | null>(null);
  const [bookingError, setBookingError] = useState("");
  const [bookingBusy, setBookingBusy] = useState(false);
  const [loginRequired, setLoginRequired] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const bookingSubmission = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/appointments", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not load live salon services.");
        if (!Array.isArray(result.services)) throw new Error("Salon services could not be loaded.");
        return result.services as Array<{ name: string; slug: string; description: string; price_paise: number; duration_minutes: number; category: string }>;
      })
      .then((live) => {
        setServices(live.map((item) => ({
          name: item.name,
          slug: item.slug,
          detail: item.description,
          price: String(Math.round(item.price_paise / 100)),
          duration: item.duration_minutes,
          category: item.category
        })));
        setService((current) => live.some((item) => item.slug === current) ? current : (live[0]?.slug ?? ""));
        setServicesLive(true);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setServicesLive(false);
        setServicesError(error instanceof Error ? error.message : "The service menu could not be loaded.");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("book") !== "1") return;
    setBookingOpen(true);
    url.searchParams.delete("book");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const selectedService = services.find((item) => item.slug === service);
    if (!servicesLive || !selectedService || !selectedDate || isSalonDateClosed(selectedDate)) {
      setAvailableSlots([]);
      setAvailabilityError("");
      setAvailabilityBusy(false);
      return () => controller.abort();
    }

    setAvailableSlots([]);
    setAvailabilityBusy(true);
    setAvailabilityError("");
    const query = new URLSearchParams({ serviceSlug: selectedService.slug, date: selectedDate });
    fetch(`/api/appointments/availability?${query}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Appointment availability could not be loaded.");
        if (!Array.isArray(result.slots) || !result.slots.every((slot: unknown) => typeof slot === "string")) {
          throw new Error("Appointment availability returned an invalid response.");
        }
        return result.slots as string[];
      })
      .then(setAvailableSlots)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setAvailableSlots([]);
        setAvailabilityError(error instanceof Error ? error.message : "Appointment availability could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setAvailabilityBusy(false);
      });
    return () => controller.abort();
  }, [service, selectedDate, services, servicesLive]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/feedback", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Customer feedback could not be loaded.");
        return result as { reviews: PublicReview[]; average: number | null; count: number };
      })
      .then((result) => {
        setReviews(result.reviews);
        setReviewAverage(result.average);
        setReviewCount(result.count);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setReviews([]);
        setReviewAverage(null);
        setReviewCount(0);
      });
    return () => controller.abort();
  }, []);

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBookingError("");
    setLoginRequired(false);
    setBookingBusy(true);
    const formData = new FormData(event.currentTarget);
    const serviceSlug = String(formData.get("serviceSlug"));
    const phone = String(formData.get("phone") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    const date = String(formData.get("date"));
    const time = String(formData.get("time"));
    const selectedService = services.find((item) => item.slug === serviceSlug);
    if (!selectedService) {
      setBookingError("There are no approved services available to book yet.");
      setBookingBusy(false);
      return;
    }
    if (isSalonDateClosed(date)) {
      setBookingError("The salon is closed on Tuesdays. Choose Wednesday to Monday.");
      setBookingBusy(false);
      return;
    }
    const startsAt = new Date(`${date}T${time}:00+05:30`);
    if (!isWithinSalonHours(startsAt, selectedService.duration)) {
      setBookingError("Choose Wednesday to Monday, between 6:00 AM and 9:00 PM India time. The service must finish by 9:00 PM.");
      setBookingBusy(false);
      return;
    }
    if (startsAt <= new Date()) {
      setBookingError("Choose an appointment time in the future.");
      setBookingBusy(false);
      return;
    }
    if (!availableSlots.some((slot) => salonTimeValueFormatter.format(new Date(slot)) === time)) {
      setBookingError("That time is no longer available. Choose one of the currently available times.");
      setBookingBusy(false);
      return;
    }
    if (bookingSubmission.current) {
      return;
    }
    bookingSubmission.current = true;
    try {
      const response = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: formData.get("fullName"),
          phone,
          email,
          serviceSlug,
          startsAt: startsAt.toISOString(),
          contactConsent: formData.get("contactConsent") === "on"
        })
      });
      const result = await response.json();
      if (response.status === 401) setLoginRequired(true);
      if (!response.ok) throw new Error(result.error ?? "We couldn't place that request. Please try again.");
      if (typeof result.appointmentId !== "string") {
        throw new Error("The salon did not return a saved appointment reference. No confirmation was recorded.");
      }
      setBookingConfirmation({
        reference: result.appointmentId,
        serviceName: selectedService.name,
        date: new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric"
        }).format(startsAt),
        time: salonTimeFormatter.format(startsAt),
        status: result.status === "requested" ? "Pending owner confirmation" : "Status returned by salon"
      });
      setSubmitted(true);
    } catch (error) {
      setBookingError(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    } finally {
      bookingSubmission.current = false;
      setBookingBusy(false);
    }
  }

  const selectedService = services.find((item) => item.slug === service);
  const visibleServices = selectedCategory
    ? services.filter((item) => selectedCategory.includes(item.category))
    : services;
  const displayedServices = showAllServices ? visibleServices : visibleServices.slice(0, 6);
  const packageService = servicesLive
    ? services.find((item) => /combo|package|ritual/i.test(`${item.name} ${item.slug} ${item.category}`))
    : undefined;

  return (
    <main id="home" className="groomix-home bg-[#10100f] text-[#f7f4ed]">
      <div className="border-b border-white/5 bg-[#0b0b0a] px-5 py-2 text-center text-[9px] font-medium uppercase tracking-[.2em] text-white/60 sm:text-[10px]">
        Men&apos;s grooming salon <span className="mx-3 text-[#c9a96e]">·</span> Hyderabad, India <span className="mx-3 text-[#c9a96e]">·</span> Wed–Mon, 6 AM–9 PM
      </div>
      <header className="relative z-20 flex min-h-[82px] items-center justify-between border-b border-white/10 bg-[#151514] px-5 py-4 text-white sm:px-[5vw]">
        <BrandLogo tone="light" className="h-[40px] w-[185px] sm:h-[48px] sm:w-[220px]" />
        <nav className="hidden items-center gap-5 text-[9px] font-semibold uppercase tracking-[.14em] text-white/75 lg:flex xl:gap-7">
          <a className="transition hover:text-[#d4b77a]" href="#home">Home</a>
          <a className="transition hover:text-[#d4b77a]" href="#services">Services</a>
          <a className="transition hover:text-[#d4b77a]" href="#packages">Packages</a>
          <a className="transition hover:text-[#d4b77a]" href="#story">Our Salon</a>
          <a className="transition hover:text-[#d4b77a]" href="#visit">Contact</a>
        </nav>
        <div className="flex items-center gap-4">
          <a href="/login" className="hidden items-center gap-2 text-[9px] font-semibold uppercase tracking-[.15em] text-white/75 transition hover:text-[#d4b77a] sm:inline-flex"><UserRound size={14} /> Login</a>
          <button onClick={() => setBookingOpen(true)} className="hidden bg-[#c9a96e] px-4 py-3 text-[9px] font-bold uppercase tracking-[.13em] text-[#171613] transition hover:bg-[#e0c58c] sm:block">
            Book Appointment <ArrowUpRight className="ml-1 inline" size={13} />
          </button>
          <button className="lg:hidden" aria-label="Toggle navigation" aria-expanded={mobileMenu} onClick={() => setMobileMenu(!mobileMenu)}>{mobileMenu ? <X /> : <Menu />}</button>
        </div>
        {mobileMenu && <nav className="absolute left-0 top-full flex w-full flex-col gap-5 border-t border-white/10 bg-[#151514] px-7 py-7 text-[10px] font-semibold uppercase tracking-widest lg:hidden">
          <a href="#home" onClick={() => setMobileMenu(false)}>Home</a><a href="#services" onClick={() => setMobileMenu(false)}>Services</a><a href="#packages" onClick={() => setMobileMenu(false)}>Packages</a><a href="#story" onClick={() => setMobileMenu(false)}>Our Salon</a><a href="#visit" onClick={() => setMobileMenu(false)}>Contact</a><a href="/login" onClick={() => setMobileMenu(false)}>Login</a>
          <button className="bg-[#c9a96e] px-5 py-3 text-left text-[#171613]" onClick={() => { setBookingOpen(true); setMobileMenu(false); }}>Book Appointment <ArrowRight className="ml-2 inline" size={13} /></button>
        </nav>}
      </header>

      <section className="relative isolate overflow-hidden bg-[#121211] text-white">
        <div className="absolute inset-y-0 right-0 -z-10 w-full md:w-[61%]">
          <div className="absolute inset-0 bg-cover bg-[center_38%]" style={{ backgroundImage: "url('https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1800&q=90')" }} />
          <div className="absolute inset-0 bg-gradient-to-r from-[#121211] via-[#121211]/55 to-[#121211]/10 md:from-[#121211] md:via-[#121211]/20 md:to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#121211]/75 via-transparent to-[#121211]/10" />
        </div>
        <div className="relative mx-auto grid min-h-[650px] max-w-[1500px] items-center gap-10 px-6 py-20 sm:px-[7vw] md:min-h-[690px] md:grid-cols-[.95fr_1.05fr] md:py-24">
          <div className="max-w-[620px] fade-up">
            <span className="inline-flex items-center gap-3 text-[9px] font-bold uppercase tracking-[.24em] text-[#d6b77b]"><span className="h-px w-8 bg-[#c9a96e]" />GROOMIX · MEN&apos;S GROOMING</span>
            <h1 className="serif mt-7 text-[54px] leading-[.98] sm:text-[68px] md:text-[76px] lg:text-[88px]">Look Sharp.<br /><i className="font-normal text-[#d8bd8b]">Feel Confident.</i></h1>
            <p className="mt-7 max-w-[420px] text-sm leading-7 text-white/70">Your style, your ritual. Discover considered hair, beard and skincare services at GROOMIX.</p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <button onClick={() => setBookingOpen(true)} className="bg-[#c9a96e] px-6 py-4 text-[9px] font-bold uppercase tracking-[.16em] text-[#11110f] transition hover:bg-[#e1c98e]">Book Appointment <ArrowRight className="ml-4 inline" size={14} /></button>
              <a href="#services" className="border border-white/30 px-6 py-4 text-[9px] font-bold uppercase tracking-[.16em] text-white transition hover:border-[#c9a96e] hover:text-[#e1c98e]">View Services <ArrowDown className="ml-3 inline" size={13} /></a>
            </div>
            <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3 text-[9px] font-semibold uppercase tracking-[.14em] text-white/65">
              <span className="flex items-center gap-2"><Star size={13} className="fill-[#c9a96e] text-[#c9a96e]" /> {reviewAverage !== null ? `${reviewAverage.toFixed(1)} / 5 · ${reviewCount} verified reviews` : "Verified customer reviews"}</span>
              <span className="h-1 w-1 rounded-full bg-[#c9a96e]" />
              <span>Wed–Mon · 6 AM–9 PM</span>
            </div>
          </div>
          <div className="hidden md:block" aria-hidden="true" />
          <div className="absolute bottom-8 right-8 hidden items-center gap-3 text-[9px] uppercase tracking-[.2em] text-white/55 lg:flex"><span className="h-px w-10 bg-[#c9a96e]" /> Your chair is waiting</div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#1a1a18] px-5 py-8 text-white sm:px-[6vw]">
        <div className="mx-auto grid max-w-6xl gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Scissors, title: "Precision haircuts", subtitle: "A cut shaped around you" },
            { icon: Sparkles, title: "Beard & shave", subtitle: "Clean lines, confident finish" },
            { icon: ShieldCheck, title: "Skin & self-care", subtitle: "Thoughtful grooming rituals" },
            { icon: Clock3, title: "Easy appointments", subtitle: "Wed–Mon · 6 AM–9 PM" }
          ].map(({ icon: Icon, title, subtitle }) => <article key={title} className="flex items-center gap-4 border-white/10 sm:border-r sm:pr-4 last:border-0">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center border border-[#c9a96e]/45 text-[#d8bd8b]"><Icon size={19} strokeWidth={1.5} /></span>
            <span><span className="block text-[10px] font-bold uppercase tracking-[.1em]">{title}</span><span className="mt-1 block text-[10px] text-white/45">{subtitle}</span></span>
          </article>)}
        </div>
      </section>

      <section className="section-pad bg-[#111110] text-white">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-5">
          <div><span className="eyebrow">Explore GROOMIX</span><h2 className="serif mt-4 text-4xl md:text-5xl">Grooming, from head to toe.</h2></div>
          <a href="#services" className="inline-flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.15em] text-[#d8bd8b]">View services <ArrowRight size={13} /></a>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {serviceCategories.map((category) => <button key={category.title} type="button" onClick={() => { setSelectedCategory(category.categories); document.getElementById("services")?.scrollIntoView({ behavior: "smooth" }); }} className="group relative h-[190px] overflow-hidden border border-white/10 text-left sm:h-[220px]">
            <div className="absolute inset-0 bg-cover bg-center transition duration-700 group-hover:scale-105" style={{ backgroundImage: `url('https://images.unsplash.com/${category.image}?auto=format&fit=crop&w=900&q=85')` }} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/10 transition group-hover:from-black/80" />
            <span className="absolute bottom-5 left-5 right-5 flex items-center justify-between text-white"><span className="serif text-2xl md:text-3xl">{category.title}</span><ArrowUpRight size={17} className="text-[#d8bd8b]" /></span>
          </button>)}
        </div>
      </section>

      <section id="story" className="section-pad grid items-center gap-14 bg-[#1a1a18] text-white md:grid-cols-2 md:gap-24">
        <div className="relative h-[430px] overflow-hidden bg-[#cfc9bd]">
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url('https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=1100&q=85')" }} />
          <div className="absolute bottom-0 left-0 bg-[#171715] px-6 py-5 text-white"><span className="serif text-3xl">01</span><span className="ml-4 text-[9px] uppercase tracking-[.16em] text-white/60">A room of our own</span></div>
        </div>
        <div className="max-w-[460px]">
          <span className="eyebrow">Our story · GROOMIX</span>
          <h2 className="serif mt-6 text-5xl leading-[1.05] md:text-[64px]">Personal style.<br />Considered care.</h2>
          <p className="mt-7 text-sm leading-7 text-white/65">GROOMIX is a men&apos;s grooming salon built around one simple idea: looking after your style should feel easy, personal and confidence-building.</p>
          <p className="mt-4 text-sm leading-7 text-white/65">From a fresh haircut to beard care and skin services, we&apos;re here to help you find a look that feels like you. Explore the current menu or get in touch with Ashoka.</p>
          <a href="#visit" className="mt-8 inline-flex items-center gap-4 border-b border-[#b99a61] pb-2 text-[10px] font-bold uppercase tracking-[.15em] text-[#e2c98e]">Meet GROOMIX <ArrowRight size={14} /></a>
        </div>
      </section>

      <section id="services" className="section-pad bg-[#0d0d0c] text-white">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div><span className="eyebrow">GROOMIX service menu</span><h2 className="serif mt-5 text-5xl md:text-[62px]">Popular services.</h2></div>
          <div className="flex flex-col items-start gap-3"><p className="max-w-[280px] text-xs leading-6 text-white/55">Services and approved prices are managed by the salon team.</p>{selectedCategory && <button onClick={() => setSelectedCategory(null)} className="text-[9px] uppercase tracking-wider text-[#d8bd8b]">Clear category filter</button>}</div>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {displayedServices.map((item) => <article key={item.name} className="group flex min-h-[205px] flex-col justify-between border border-white/10 bg-[#191918] p-6 transition duration-300 hover:-translate-y-1 hover:border-[#c9a96e]/60 hover:bg-[#20201e]">
            <div className="flex items-start justify-between gap-4"><span className="flex h-10 w-10 items-center justify-center border border-[#c9a96e]/35 text-[#d8bd8b]"><Scissors size={17} strokeWidth={1.5} /></span><span className="text-[9px] font-semibold uppercase tracking-[.14em] text-[#d8bd8b]">{item.category}</span></div>
            <div className="mt-6"><h3 className="serif text-2xl">{item.name}</h3><p className="mt-2 line-clamp-2 text-[10px] leading-5 text-white/45">{item.detail || "A considered service, tailored to your style."} <span className="mx-1 text-[#c9a96e]">·</span>{item.duration} min</p></div>
            <div className="mt-5 flex items-end justify-between border-t border-white/10 pt-4"><span><span className="block text-[8px] uppercase tracking-[.16em] text-white/40">From</span><span className="serif mt-1 block text-2xl text-[#f4eee1]">₹{item.price}</span></span><button aria-label={`Book ${item.name}`} onClick={() => { setService(item.slug); setBookingOpen(true); }} className="inline-flex items-center gap-2 pb-1 text-[9px] font-bold uppercase tracking-[.14em] text-[#d8bd8b] transition hover:text-white">Book now <ArrowRight size={12} /></button></div>
          </article>)}
          {visibleServices.length === 0 && <p className="col-span-full border border-white/10 bg-[#191918] py-12 text-center text-sm text-white/60">{servicesError || (servicesLive ? "No approved services are currently listed in this category." : "Live services and booking become available after Supabase is configured and service prices are approved.")}</p>}
        </div>
        {visibleServices.length > 6 && <button onClick={() => setShowAllServices((current) => !current)} className="mt-5 text-[9px] uppercase tracking-wider text-[#d8bd8b]">{showAllServices ? "Show fewer services" : `View all ${visibleServices.length} services`}</button>}
        <p className="mt-7 text-[10px] text-white/45">{servicesLive ? "Live services and owner-approved prices from the salon database · INR." : "No proposed price is shown as final. Service pricing must be approved by the salon."}</p>
      </section>

      <section id="grooming" className="section-pad bg-[#171716] text-white">
        <div className="mx-auto max-w-[720px] text-center"><span className="eyebrow">The GROOMIX experience</span><h2 className="serif mt-5 text-5xl md:text-[62px]">Grooming, your way.</h2><p className="mx-auto mt-5 max-w-xl text-sm leading-7 text-white/55">Explore the services that matter to your routine. Bookable services and current pricing are shown in the live menu above.</p></div>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            { title: "Men's haircuts", image: "photo-1621605815971-fbc98d665033", text: "From a neat classic cut to a sharper, modern finish, find the style that works for you." },
            { title: "Beard grooming", image: "photo-1622286342621-4bd786c2447c", text: "Shape, tidy and refine your beard with a finish tailored to your look." },
            { title: "Facial & skincare", image: "photo-1622296089863-eb7fc530daa8", text: "Ask about facial and skincare availability. Current services and prices are confirmed by the salon." }
          ].map((item) => <article key={item.title} className="overflow-hidden border border-white/10 bg-[#20201e]">
            <div className="h-56 bg-cover bg-center" style={{ backgroundImage: `url('https://images.unsplash.com/${item.image}?auto=format&fit=crop&w=900&q=85')` }} />
            <div className="p-6"><h3 className="serif text-3xl">{item.title}</h3><p className="mt-3 min-h-[72px] text-xs leading-6 text-white/55">{item.text}</p><a className="mt-4 inline-flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.14em] text-[#d8bd8b]" href="#services">Explore services <ArrowRight size={12} /></a></div>
          </article>)}
        </div>
      </section>

      <section id="packages" className="section-pad bg-[#191917] text-white">
        <div className="grid items-center gap-10 md:grid-cols-[1fr_auto]">
          <div><span className="eyebrow">Grooming packages</span><h2 className="serif mt-5 text-5xl md:text-[62px]">The complete ritual.</h2><p className="mt-5 max-w-xl text-sm leading-7 text-white/60">Package options and prices are shown only when configured in the live salon menu. Contact Ashoka to ask about current availability.</p></div>
          {packageService ? <article className="min-w-[220px] border border-[#c9a96e]/35 bg-white/[.04] p-7"><Sparkles className="text-[#d8bd8b]" size={20} /><p className="eyebrow mt-5">On the live menu</p><h3 className="serif mt-3 text-3xl">{packageService.name}</h3><p className="mt-2 text-xs text-white/50">{packageService.duration} min</p><p className="serif mt-5 text-3xl">₹{packageService.price}</p><button onClick={() => { setService(packageService.slug); setBookingOpen(true); }} className="mt-5 inline-flex items-center gap-2 text-[9px] uppercase tracking-[.14em] text-[#d8bd8b]">Request this service <ArrowRight size={12} /></button></article> : <div className="max-w-sm border border-white/15 p-7"><p className="text-sm leading-6 text-white/65">{servicesLive ? "No grooming package is currently listed in the live service menu." : "Package details will appear here after the live service menu is connected."}</p><a href="#visit" className="mt-5 inline-flex items-center gap-2 text-[9px] uppercase tracking-[.14em] text-[#d8bd8b]">Ask Ashoka <ArrowRight size={12} /></a></div>}
        </div>
      </section>

      <section className="section-pad bg-[#111110] text-white">
        <div className="mb-12 max-w-2xl"><span className="eyebrow">Why choose GROOMIX</span><h2 className="serif mt-5 text-5xl md:text-[62px]">The details make it yours.</h2></div>
        <div className="grid gap-8 md:grid-cols-3">
          {[
            ["01", "A personal consultation", "Talk through the style you want and the routine that works for you."],
            ["02", "A clear menu", "See current services and prices from the salon database when connected."],
            ["03", "A considered visit", "Request a time online; the salon confirms your appointment before it is final."]
          ].map(([number, title, text]) => <article key={number} className="border-t border-[#c9a96e] pt-5"><span className="serif text-2xl text-[#d8bd8b]">{number}</span><h3 className="serif mt-5 text-2xl">{title}</h3><p className="mt-3 text-xs leading-6 text-white/55">{text}</p></article>)}
        </div>
      </section>

      <section id="looks" className="section-pad bg-[#171716] text-white">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-4"><div><span className="eyebrow">Bring a reference. Leave with your version.</span><h2 className="serif mt-5 text-5xl md:text-[62px]">The lookbook.</h2></div><a className="text-[10px] uppercase tracking-[.15em] text-white/55 hover:text-[#d8bd8b]" href="https://instagram.com/ashoka.555555" target="_blank" rel="noreferrer"><Instagram size={15} className="mr-2 inline" /> @ashoka.555555</a></div>
        <div className="grid gap-4 md:grid-cols-3">{looks.map((look, index) => <article key={look.name} className={`group relative h-[400px] overflow-hidden bg-[#d1cec6] ${index % 3 === 1 ? "md:mt-12" : ""}`}>
          <div className="absolute inset-0 bg-cover bg-center transition duration-700 group-hover:scale-105" style={{ backgroundImage: `url('https://images.unsplash.com/${look.photo}?auto=format&fit=crop&w=800&q=85')` }} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" /><div className="absolute bottom-6 left-6 text-white"><span className="text-[9px] uppercase tracking-[.17em] text-[#d3b77f]">{look.category}</span><h3 className="serif mt-2 text-3xl">{look.name}</h3></div>
        </article>)}</div>
      </section>

      <section className="bg-[#10100f] px-6 py-20 text-center text-white">
        <Sparkles className="mx-auto text-[#d8bd8b]" size={20} /><p className="eyebrow mt-5">Verified customer feedback</p><h2 className="serif mx-auto mt-3 max-w-[710px] text-3xl leading-snug md:text-[42px]">Your experience matters.</h2>
        {reviewAverage !== null && <p className="mt-4 flex items-center justify-center gap-2 text-sm text-[#d8bd8b]"><Star size={15} fill="currentColor" /> {reviewAverage.toFixed(1)} average · {reviewCount} approved review{reviewCount === 1 ? "" : "s"}</p>}
        {reviews.length ? <div className="mx-auto mt-8 grid max-w-5xl gap-4 text-left md:grid-cols-2">{reviews.slice(0, 4).map((review) => <article key={`${review.created_at}-${review.customer_name}`} className="border border-white/10 bg-[#1a1a18] p-6"><div className="flex items-center gap-1 text-[#d8bd8b]">{Array.from({ length: review.rating }, (_, index) => <Star key={index} size={13} fill="currentColor" />)}</div><p className="mt-4 text-sm leading-6 text-white/80">“{review.comments}”</p><p className="mt-4 text-[9px] uppercase tracking-wider text-white/45">Verified customer · {review.customer_name}</p></article>)}</div> : <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-white/50">No approved customer reviews yet. Reviews are displayed only after completion, submission and salon approval.</p>}
      </section>

      <section id="visit" className="section-pad grid gap-12 bg-[#171715] text-white md:grid-cols-2 md:gap-20">
        <div><span className="eyebrow">Contact & location</span><h2 className="serif mt-5 text-5xl md:text-[62px]">Let&apos;s get you ready.</h2><p className="mt-5 max-w-sm text-sm leading-7 text-white/60">GROOMIX is in Hyderabad, India. The exact street address is being confirmed; please contact Ashoka before visiting.</p>
          <button onClick={() => setBookingOpen(true)} className="mt-8 bg-[#c9a96e] px-7 py-4 text-[10px] font-bold uppercase tracking-[.17em] text-[#11110f]">Book appointment <ArrowRight size={14} className="ml-5 inline" /></button>
        </div>
        <div className="grid grid-cols-2 gap-8 border-t border-white/15 pt-7 md:border-l md:border-t-0 md:pl-12">
          <div><span className="eyebrow">Location</span><p className="mt-4 text-sm leading-6 text-white/75">Hyderabad, India<br /><span className="text-white/40">Street address to be confirmed</span></p><span className="mt-4 inline-block text-[9px] uppercase tracking-widest text-[#c9a96e]">Map link coming soon</span></div>
          <div><span className="eyebrow">Opening hours</span><p className="mt-4 text-sm leading-7 text-white/75">Wednesday–Monday<br />6:00 AM–9:00 PM<br /><span className="text-[#d8bd8b]">Tuesday · Closed</span></p></div>
          <div className="col-span-2 border-t border-white/15 pt-6"><span className="eyebrow">Salon contact · Ashoka</span><div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/75"><a href="tel:+919663427720"><Phone size={14} className="mr-2 inline text-[#c9a96e]" />+91 96634 27720</a><a href="mailto:ashoka6031@gmail.com"><Mail size={14} className="mr-2 inline text-[#c9a96e]" />ashoka6031@gmail.com</a><a href="https://instagram.com/ashoka.555555" target="_blank" rel="noreferrer"><Instagram size={14} className="mr-2 inline text-[#c9a96e]" />@ashoka.555555 <ArrowUpRight size={12} className="ml-1 inline" /></a></div></div>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-6 bg-[#11110f] px-[6vw] py-7">
        <BrandLogo tone="light" className="h-[44px] w-[205px]" />
        <span className="text-[9px] tracking-wide text-white/45">© 2026 GROOMIX · LOOK SHARP. FEEL CONFIDENT.</span>
        <div className="flex flex-wrap gap-5 text-[9px] uppercase tracking-widest text-white/55"><a href="https://instagram.com/ashoka.555555" target="_blank" rel="noreferrer">Instagram</a><a href="/admin">Salon team</a><a href="/customer">My visits</a></div>
      </footer>

      {bookingOpen && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="booking-title">
        <div className="relative my-6 w-full max-w-[520px] bg-[#f6f4ef] p-7 sm:p-10">
          <button aria-label="Close booking" onClick={() => { setBookingOpen(false); setSubmitted(false); }} className="absolute right-5 top-5 text-[#77746c]"><X size={20} /></button>
          {!submitted ? <>
            <span className="eyebrow">The first step</span><h2 id="booking-title" className="serif mt-3 text-4xl">Find your time.</h2><p className="mt-2 text-xs leading-5 text-[#77746c]">Choose a service and we’ll be in touch to confirm your chair.</p>
            <form onSubmit={submitBooking} className="mt-7 space-y-4">
              <label className="block text-[9px] uppercase tracking-[.15em]">Your name<input name="fullName" required minLength={2} maxLength={120} placeholder="How should we greet you?" className="mt-2 block w-full border border-black/15 bg-transparent px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]" /></label>
              <p className="text-[10px] leading-5 text-[#77746c]">Your verified sign-in email will be attached to this booking. Add a mobile number if you would like the salon to have it too.</p>
              <label className="block text-[9px] uppercase tracking-[.15em]">Mobile number <span className="normal-case tracking-normal text-[#89877f]">optional</span><input name="phone" pattern="[6-9][0-9]{9}" inputMode="numeric" placeholder="10-digit Indian contact number" className="mt-2 block w-full border border-black/15 bg-transparent px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]" /></label>
              <label className="block text-[9px] uppercase tracking-[.15em]">Your service<select name="serviceSlug" value={service} onChange={(e) => setService(e.target.value)} className="mt-2 block w-full border border-black/15 bg-transparent px-4 py-3 text-sm normal-case tracking-normal outline-none focus:border-[#b99a61]">{services.map((item) => <option key={item.slug} value={item.slug}>{item.name} · ₹{item.price}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-4">
                <label className="block text-[9px] uppercase tracking-[.15em]">Date<input name="date" required type="date" min={getSalonDate()} max={getSalonDate(new Date(Date.now() + 90 * 86400000))} value={selectedDate} onChange={(event) => { setSelectedDate(event.target.value); setBookingError(isSalonDateClosed(event.target.value) ? "The salon is closed on Tuesdays. Choose Wednesday to Monday." : ""); }} className="mt-2 block w-full border border-black/15 bg-transparent px-3 py-3 text-sm tracking-normal outline-none focus:border-[#b99a61]" /><span className="mt-1 block text-[8px] normal-case tracking-normal text-[#89877f]">Wednesday–Monday · Tuesday closed</span></label>
                <label className="block text-[9px] uppercase tracking-[.15em]">Preferred time<select key={`${service}-${selectedDate}`} name="time" required defaultValue="" disabled={!selectedService || isSalonDateClosed(selectedDate) || availabilityBusy || availableSlots.length === 0} className="mt-2 block w-full border border-black/15 bg-transparent px-3 py-3 text-sm tracking-normal outline-none focus:border-[#b99a61] disabled:opacity-50"><option value="" disabled>{!selectedService ? "No approved services" : isSalonDateClosed(selectedDate) ? "Tuesday closed" : availabilityBusy ? "Checking availability…" : availableSlots.length ? "Select available time" : "No available times"}</option>{availableSlots.map((slot) => { const slotDate = new Date(slot); return <option value={salonTimeValueFormatter.format(slotDate)} key={slot}>{salonTimeFormatter.format(slotDate)}</option>; })}</select><span className="mt-1 block text-[8px] normal-case tracking-normal text-[#89877f]">{availabilityError || "Live salon availability · Wednesday–Monday, 6:00 AM–9:00 PM"}</span></label>
              </div>
              <label className="flex gap-2 text-[10px] leading-5 text-[#77746c]"><input name="contactConsent" required type="checkbox" className="mt-1 accent-[#ad905b]" /> I consent to the salon contacting me about this appointment using the contact detail I provided. This is not marketing consent.</label>
              {bookingError && <p role="alert" className="text-xs text-red-700">{bookingError}{loginRequired && <> <a href="/login?next=%2F%3Fbook%3D1" target="_blank" rel="noreferrer" className="font-semibold underline">Sign in to your customer account</a>, then return here and retry.</>}</p>}
              {(!servicesLive || !services.length) && <p role="status" className="text-[10px] leading-5 text-amber-800">{servicesError || "Online booking will open after an active service and approved price are configured."}</p>}
              <button disabled={bookingBusy || !servicesLive || !services.length} className="w-full bg-[#171715] py-4 text-[10px] font-bold uppercase tracking-[.15em] text-white transition hover:bg-[#36342f] disabled:cursor-not-allowed disabled:opacity-50">{bookingBusy ? "Sending request…" : "Request appointment"} <ArrowRight size={14} className="ml-3 inline" /></button>
            </form>
            <p className="mt-4 text-center text-[9px] leading-4 text-[#8b8981]"><MapPin size={11} className="mr-1 inline" /> Hyderabad, India · Address details to be confirmed · Requests require salon confirmation</p>
          </> : <div className="py-10 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#e5dfd1] text-[#877044]"><Check /></div><h2 className="serif mt-6 text-4xl">Request received.</h2><p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-[#77746c]">Your request is saved and is awaiting salon confirmation. We have not taken payment or sent any WhatsApp message.</p>{bookingConfirmation && <div className="mx-auto mt-5 max-w-sm border-y border-black/10 py-4 text-left text-xs leading-6 text-[#4c4a44]"><p><strong>Service:</strong> {bookingConfirmation.serviceName}</p><p><strong>Date:</strong> {bookingConfirmation.date}</p><p><strong>Time:</strong> {bookingConfirmation.time} IST</p><p><strong>Status:</strong> {bookingConfirmation.status}</p><p className="mt-2 break-all text-[9px] text-[#89877f]"><strong>Reference:</strong> {bookingConfirmation.reference}</p></div>}<button onClick={() => { setBookingOpen(false); setSubmitted(false); setBookingError(""); setLoginRequired(false); setBookingConfirmation(null); }} className="mt-7 border-b border-[#b99a61] pb-2 text-[10px] uppercase tracking-widest">Back to GROOMIX</button></div>}
        </div>
      </div>}
    </main>
  );
}
