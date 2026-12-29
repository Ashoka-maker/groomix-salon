"use client";

import {
  ArrowDown, ArrowRight, ArrowUpRight, Clock3, Instagram, LoaderCircle, Mail,
  Menu, MessageCircle, Phone, RefreshCw, Scissors, ShieldCheck, Sparkles, Star, UserRound, X
} from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";

type SalonService = {
  name: string;
  slug: string;
  detail: string;
  price: string;
  duration: number;
  category: string;
};
type PublicReview = { rating: number; comments: string; customer_name: string; created_at: string };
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
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesRetry, setServicesRetry] = useState(0);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [reviewAverage, setReviewAverage] = useState<number | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsError, setReviewsError] = useState("");
  const [reviewsRetry, setReviewsRetry] = useState(0);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string[] | null>(null);
  const [showAllServices, setShowAllServices] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setServicesLoading(true);
    setServicesError("");
    fetch("/api/appointments", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.services)) throw new Error("service-menu-unavailable");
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
        setServicesLive(true);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setServicesLive(false);
        setServices([]);
        setServicesError("We couldn’t load the service menu right now. Please try again or contact the salon.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setServicesLoading(false);
      });
    return () => controller.abort();
  }, [servicesRetry]);

  useEffect(() => {
    const controller = new AbortController();
    setReviewsLoading(true);
    setReviewsError("");
    fetch("/api/feedback", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.reviews)) throw new Error("reviews-unavailable");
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
        setReviewsError("Customer reviews couldn’t be loaded right now. Please try again later.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setReviewsLoading(false);
      });
    return () => controller.abort();
  }, [reviewsRetry]);

  const contactWhatsAppHref = `https://wa.me/919663427720?${new URLSearchParams({
    text: "Hello GROOMIX, I’d like to know more about your services."
  })}`;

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
      <header className="relative z-20 flex min-h-[76px] items-center justify-between gap-3 border-b border-white/10 bg-[#151514] px-4 py-4 text-white sm:min-h-[82px] sm:px-[5vw]">
        <BrandLogo tone="light" className="h-[40px] w-[185px] sm:h-[48px] sm:w-[220px]" />
        <nav className="hidden min-w-0 items-center gap-5 text-[9px] font-semibold uppercase tracking-[.14em] text-white/75 xl:flex xl:gap-7">
          <a className="transition hover:text-[#d4b77a]" href="#home">Home</a>
          <a className="transition hover:text-[#d4b77a]" href="#services">Services</a>
          <a className="transition hover:text-[#d4b77a]" href="#packages">Packages</a>
          <a className="transition hover:text-[#d4b77a]" href="#story">Our Salon</a>
          <a className="transition hover:text-[#d4b77a]" href="#visit">Contact</a>
        </nav>
        <div className="flex items-center gap-4">
          <a href="/login" className="hidden min-h-11 items-center gap-2 whitespace-nowrap text-[9px] font-semibold uppercase tracking-[.15em] text-white/75 transition hover:text-[#d4b77a] sm:inline-flex"><UserRound size={14} /> Login</a>
          <Link href="/book" className="hidden min-h-11 items-center whitespace-nowrap bg-[#c9a96e] px-4 py-3 text-[9px] font-bold uppercase tracking-[.13em] text-[#171613] transition hover:bg-[#e0c58c] sm:flex">
            Book Appointment <ArrowUpRight className="ml-1 inline" size={13} />
          </Link>
          <button className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#e2c98e] xl:hidden" aria-label="Toggle navigation" aria-expanded={mobileMenu} onClick={() => setMobileMenu(!mobileMenu)}>{mobileMenu ? <X /> : <Menu />}</button>
        </div>
        {mobileMenu && <nav className="absolute left-0 top-full flex w-full flex-col gap-3 border-t border-white/10 bg-[#151514] px-5 py-5 text-[10px] font-semibold uppercase tracking-widest sm:px-7 sm:py-7 xl:hidden">
          <a href="#home" onClick={() => setMobileMenu(false)}>Home</a><a href="#services" onClick={() => setMobileMenu(false)}>Services</a><a href="#packages" onClick={() => setMobileMenu(false)}>Packages</a><a href="#story" onClick={() => setMobileMenu(false)}>Our Salon</a><a href="#visit" onClick={() => setMobileMenu(false)}>Contact</a><a href="/login" onClick={() => setMobileMenu(false)}>Login</a>
          <Link className="bg-[#c9a96e] px-5 py-3 text-left text-[#171613]" href="/book" onClick={() => setMobileMenu(false)}>Book Appointment <ArrowRight className="ml-2 inline" size={13} /></Link>
        </nav>}
      </header>

      <section className="relative isolate overflow-hidden bg-[#121211] text-white">
        <div className="absolute inset-y-0 right-0 -z-10 w-full md:w-[61%]">
          <div className="absolute inset-0 bg-cover bg-[center_38%]" style={{ backgroundImage: "url('https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1800&q=90')" }} />
          <div className="absolute inset-0 bg-gradient-to-r from-[#121211] via-[#121211]/55 to-[#121211]/10 md:from-[#121211] md:via-[#121211]/20 md:to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#121211]/75 via-transparent to-[#121211]/10" />
        </div>
        <div className="relative mx-auto grid min-h-[580px] max-w-[1500px] items-center gap-10 px-5 py-16 sm:min-h-[650px] sm:px-[7vw] sm:py-20 md:min-h-[690px] md:grid-cols-[.95fr_1.05fr] md:py-24">
          <div className="min-w-0 max-w-[620px] fade-up">
            <span className="inline-flex items-center gap-3 text-[9px] font-bold uppercase tracking-[.24em] text-[#d6b77b]"><span className="h-px w-8 bg-[#c9a96e]" />GROOMIX · MEN&apos;S GROOMING</span>
            <h1 className="serif mt-7 text-[clamp(2.6rem,10vw,3.8rem)] leading-[.98] sm:text-[68px] md:text-[76px] lg:text-[88px]">Look Sharp.<br /><i className="font-normal text-[#d8bd8b]">Feel Confident.</i></h1>
            <p className="mt-7 max-w-[420px] text-sm leading-7 text-white/70">Your style, your ritual. Discover considered hair, beard and skincare services at GROOMIX.</p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <Link href="/book" className="bg-[#c9a96e] px-6 py-4 text-[9px] font-bold uppercase tracking-[.16em] text-[#11110f] transition hover:bg-[#e1c98e]">Book Appointment <ArrowRight className="ml-4 inline" size={14} /></Link>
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
          <div className="min-w-0"><span className="eyebrow">Explore GROOMIX</span><h2 className="serif mt-4 break-words text-3xl sm:text-4xl md:text-5xl">Grooming, from head to toe.</h2></div>
          <a href="#services" className="inline-flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.15em] text-[#d8bd8b]">View services <ArrowRight size={13} /></a>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {serviceCategories.map((category) => <button key={category.title} type="button" onClick={() => { setSelectedCategory(category.categories); document.getElementById("services")?.scrollIntoView({ behavior: "smooth" }); }} className="group relative h-[190px] min-w-0 overflow-hidden border border-white/10 text-left sm:h-[220px]">
            <div className="absolute inset-0 bg-cover bg-center transition duration-700 group-hover:scale-105" style={{ backgroundImage: `url('https://images.unsplash.com/${category.image}?auto=format&fit=crop&w=900&q=85')` }} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/10 transition group-hover:from-black/80" />
            <span className="absolute bottom-5 left-5 right-5 flex items-center justify-between gap-2 text-white"><span className="serif break-words text-xl min-[390px]:text-2xl md:text-3xl">{category.title}</span><ArrowUpRight size={17} className="shrink-0 text-[#d8bd8b]" /></span>
          </button>)}
        </div>
      </section>

      <section id="story" className="section-pad grid items-center gap-14 bg-[#1a1a18] text-white md:grid-cols-2 md:gap-24">
        <div className="relative h-[300px] overflow-hidden bg-[#cfc9bd] sm:h-[430px]">
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url('https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=1100&q=85')" }} />
          <div className="absolute bottom-0 left-0 bg-[#171715] px-6 py-5 text-white"><span className="serif text-3xl">01</span><span className="ml-4 text-[9px] uppercase tracking-[.16em] text-white/60">A room of our own</span></div>
        </div>
        <div className="min-w-0 max-w-[460px]">
          <span className="eyebrow">Our story · GROOMIX</span>
          <h2 className="serif mt-6 text-4xl leading-[1.05] sm:text-5xl md:text-[64px]">Personal style.<br />Considered care.</h2>
          <p className="mt-7 text-sm leading-7 text-white/65">GROOMIX is a men&apos;s grooming salon built around one simple idea: looking after your style should feel easy, personal and confidence-building.</p>
          <p className="mt-4 text-sm leading-7 text-white/65">From a fresh haircut to beard care and skin services, we&apos;re here to help you find a look that feels like you. Explore the current menu or get in touch with Ashoka.</p>
          <a href="#visit" className="mt-8 inline-flex items-center gap-4 border-b border-[#b99a61] pb-2 text-[10px] font-bold uppercase tracking-[.15em] text-[#e2c98e]">Meet GROOMIX <ArrowRight size={14} /></a>
        </div>
      </section>

      <section id="services" className="section-pad bg-[#0d0d0c] text-white">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0"><span className="eyebrow">GROOMIX service menu</span><h2 className="serif mt-5 text-4xl sm:text-5xl md:text-[62px]">Popular services.</h2></div>
          <div className="flex flex-col items-start gap-3"><p className="max-w-[280px] text-xs leading-6 text-white/55">Services and approved prices are managed by the salon team.</p>{selectedCategory && <button onClick={() => setSelectedCategory(null)} className="text-[9px] uppercase tracking-wider text-[#d8bd8b]">Clear category filter</button>}</div>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {displayedServices.map((item) => <article key={item.name} className="group flex min-h-[205px] min-w-0 flex-col justify-between border border-white/10 bg-[#191918] p-4 transition duration-300 hover:-translate-y-1 hover:border-[#c9a96e]/60 hover:bg-[#20201e] sm:p-6">
            <div className="flex min-w-0 items-start justify-between gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center border border-[#c9a96e]/35 text-[#d8bd8b]"><Scissors size={17} strokeWidth={1.5} /></span><span className="max-w-[65%] break-words text-right text-[9px] font-semibold uppercase tracking-[.14em] text-[#d8bd8b]">{item.category}</span></div>
            <div className="mt-6 min-w-0"><h3 className="serif break-words text-2xl">{item.name}</h3><p className="mt-2 line-clamp-2 text-[10px] leading-5 text-white/45">{item.detail || "A considered service, tailored to your style."} <span className="mx-1 text-[#c9a96e]">·</span>{item.duration} min</p></div>
            <div className="mt-5 flex items-end justify-between border-t border-white/10 pt-4"><span><span className="block text-[8px] uppercase tracking-[.16em] text-white/40">From</span><span className="serif mt-1 block text-2xl text-[#f4eee1]">₹{item.price}</span></span><Link aria-label={`Book ${item.name}`} href={`/book?service=${encodeURIComponent(item.slug)}`} className="inline-flex min-h-11 items-center gap-2 pb-1 text-[9px] font-bold uppercase tracking-[.14em] text-[#d8bd8b] transition hover:text-white">Book now <ArrowRight size={12} /></Link></div>
          </article>)}
          {servicesLoading && visibleServices.length === 0 && <div role="status" className="col-span-full flex items-center justify-center gap-3 border border-white/10 bg-[#191918] py-12 text-sm text-white/65"><LoaderCircle size={18} className="animate-spin text-[#d8bd8b]" /> Loading current salon services…</div>}
          {!servicesLoading && servicesError && visibleServices.length === 0 && <div className="col-span-full border border-white/10 bg-[#191918] p-6 text-center">
            <p role="alert" className="text-sm leading-6 text-white/70">{servicesError}</p>
            <button type="button" onClick={() => setServicesRetry((attempt) => attempt + 1)} className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 border border-[#c9a96e]/60 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#e2c98e] hover:bg-white/5"><RefreshCw size={14} /> Try again</button>
            <div className="mt-4 flex flex-wrap justify-center gap-4 text-xs">
              <a href="tel:+919663427720" className="inline-flex min-h-11 items-center gap-2 text-white/75 underline underline-offset-4"><Phone size={14} /> Call the salon</a>
              <a href={contactWhatsAppHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-white/75 underline underline-offset-4"><MessageCircle size={14} /> WhatsApp the salon</a>
            </div>
          </div>}
          {!servicesLoading && !servicesError && visibleServices.length === 0 && <div className="col-span-full border border-white/10 bg-[#191918] p-8 text-center text-sm leading-6 text-white/60">
            <p>{servicesLive
              ? services.length > 0
                ? "No approved services are listed in this category right now."
                : "There are no approved services available to book right now."
              : "The salon’s bookable services aren’t available at the moment."}</p>
            {services.length === 0 && <div className="mt-3 flex flex-wrap justify-center gap-4 text-xs">
              <a href="tel:+919663427720" className="inline-flex min-h-11 items-center gap-2 text-white/75 underline underline-offset-4"><Phone size={14} /> Call the salon</a>
              <a href={contactWhatsAppHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-white/75 underline underline-offset-4"><MessageCircle size={14} /> WhatsApp the salon</a>
            </div>}
          </div>}
        </div>
        {visibleServices.length > 6 && <button onClick={() => setShowAllServices((current) => !current)} className="mt-5 text-[9px] uppercase tracking-wider text-[#d8bd8b]">{showAllServices ? "Show fewer services" : `View all ${visibleServices.length} services`}</button>}
        <p className="mt-7 text-[10px] text-white/45">{servicesLive ? "Live services and owner-approved prices from the salon database · INR." : "No proposed price is shown as final. Service pricing must be approved by the salon."}</p>
      </section>

      <section id="grooming" className="section-pad bg-[#171716] text-white">
        <div className="mx-auto max-w-[720px] text-center"><span className="eyebrow">The GROOMIX experience</span><h2 className="serif mt-5 text-4xl sm:text-5xl md:text-[62px]">Grooming, your way.</h2><p className="mx-auto mt-5 max-w-xl text-sm leading-7 text-white/55">Explore the services that matter to your routine. Bookable services and current pricing are shown in the live menu above.</p></div>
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
          <div className="min-w-0"><span className="eyebrow">Grooming packages</span><h2 className="serif mt-5 text-4xl sm:text-5xl md:text-[62px]">The complete ritual.</h2><p className="mt-5 max-w-xl text-sm leading-7 text-white/60">Package options and prices are shown only when configured in the live salon menu. Contact Ashoka to ask about current availability.</p></div>
          {packageService ? <article className="w-full min-w-0 max-w-sm border border-[#c9a96e]/35 bg-white/[.04] p-5 sm:p-7"><Sparkles className="text-[#d8bd8b]" size={20} /><p className="eyebrow mt-5">On the live menu</p><h3 className="serif mt-3 break-words text-3xl">{packageService.name}</h3><p className="mt-2 text-xs text-white/50">{packageService.duration} min</p><p className="serif mt-5 text-3xl">₹{packageService.price}</p><Link href={`/book?service=${encodeURIComponent(packageService.slug)}`} className="mt-5 inline-flex min-h-11 items-center gap-2 text-[9px] uppercase tracking-[.14em] text-[#d8bd8b]">Request this service <ArrowRight size={12} /></Link></article> : <div className="max-w-sm border border-white/15 p-7"><p className="text-sm leading-6 text-white/65">{servicesLive ? "No grooming package is currently listed in the live service menu." : "Package details will appear here after the live service menu is connected."}</p><a href="#visit" className="mt-5 inline-flex items-center gap-2 text-[9px] uppercase tracking-[.14em] text-[#d8bd8b]">Ask Ashoka <ArrowRight size={12} /></a></div>}
        </div>
      </section>

      <section className="section-pad bg-[#111110] text-white">
        <div className="mb-12 max-w-2xl"><span className="eyebrow">Why choose GROOMIX</span><h2 className="serif mt-5 text-4xl sm:text-5xl md:text-[62px]">The details make it yours.</h2></div>
        <div className="grid gap-8 md:grid-cols-3">
          {[
            ["01", "A personal consultation", "Talk through the style you want and the routine that works for you."],
            ["02", "A clear menu", "See current services and prices from the salon database when connected."],
            ["03", "A considered visit", "Request a time online; the salon confirms your appointment before it is final."]
          ].map(([number, title, text]) => <article key={number} className="border-t border-[#c9a96e] pt-5"><span className="serif text-2xl text-[#d8bd8b]">{number}</span><h3 className="serif mt-5 text-2xl">{title}</h3><p className="mt-3 text-xs leading-6 text-white/55">{text}</p></article>)}
        </div>
      </section>

      <section id="looks" className="section-pad bg-[#171716] text-white">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-4"><div className="min-w-0"><span className="eyebrow">Bring a reference. Leave with your version.</span><h2 className="serif mt-5 text-4xl sm:text-5xl md:text-[62px]">The lookbook.</h2></div><a className="text-[10px] uppercase tracking-[.15em] text-white/55 hover:text-[#d8bd8b]" href="https://instagram.com/ashoka.555555" target="_blank" rel="noreferrer"><Instagram size={15} className="mr-2 inline" /> @ashoka.555555</a></div>
        <div className="grid gap-4 md:grid-cols-3">{looks.map((look, index) => <article key={look.name} className={`group relative h-[400px] overflow-hidden bg-[#d1cec6] ${index % 3 === 1 ? "md:mt-12" : ""}`}>
          <div className="absolute inset-0 bg-cover bg-center transition duration-700 group-hover:scale-105" style={{ backgroundImage: `url('https://images.unsplash.com/${look.photo}?auto=format&fit=crop&w=800&q=85')` }} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" /><div className="absolute bottom-6 left-6 text-white"><span className="text-[9px] uppercase tracking-[.17em] text-[#d3b77f]">{look.category}</span><h3 className="serif mt-2 text-3xl">{look.name}</h3></div>
        </article>)}</div>
      </section>

      <section className="bg-[#10100f] px-6 py-20 text-center text-white">
        <Sparkles className="mx-auto text-[#d8bd8b]" size={20} /><p className="eyebrow mt-5">Verified customer feedback</p><h2 className="serif mx-auto mt-3 max-w-[710px] text-3xl leading-snug md:text-[42px]">Your experience matters.</h2>
        {reviewAverage !== null && <p className="mt-4 flex items-center justify-center gap-2 text-sm text-[#d8bd8b]"><Star size={15} fill="currentColor" /> {reviewAverage.toFixed(1)} average · {reviewCount} approved review{reviewCount === 1 ? "" : "s"}</p>}
        {reviewsLoading ? <p role="status" className="mx-auto mt-5 flex items-center justify-center gap-2 text-sm text-white/60"><LoaderCircle size={16} className="animate-spin text-[#d8bd8b]" /> Loading approved customer reviews…</p>
          : reviewsError ? <div className="mx-auto mt-5 max-w-lg">
            <p role="alert" className="text-sm leading-6 text-white/65">{reviewsError}</p>
            <button type="button" onClick={() => setReviewsRetry((attempt) => attempt + 1)} className="mt-3 inline-flex min-h-11 items-center gap-2 border border-[#c9a96e]/60 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#e2c98e] hover:bg-white/5"><RefreshCw size={14} /> Try again</button>
          </div>
          : reviews.length ? <div className="mx-auto mt-8 grid max-w-5xl gap-4 text-left md:grid-cols-2">{reviews.slice(0, 4).map((review) => <article key={`${review.created_at}-${review.customer_name}`} className="border border-white/10 bg-[#1a1a18] p-6"><div className="flex items-center gap-1 text-[#d8bd8b]">{Array.from({ length: review.rating }, (_, index) => <Star key={index} size={13} fill="currentColor" />)}</div><p className="mt-4 text-sm leading-6 text-white/80">“{review.comments}”</p><p className="mt-4 text-[9px] uppercase tracking-wider text-white/45">Verified customer · {review.customer_name}</p></article>)}</div>
          : <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-white/50">No approved customer reviews yet. Reviews are displayed only after completion, submission and salon approval.</p>}
      </section>

      <section id="visit" className="section-pad grid gap-12 bg-[#171715] text-white md:grid-cols-2 md:gap-20">
        <div className="min-w-0"><span className="eyebrow">Contact & location</span><h2 className="serif mt-5 text-4xl sm:text-5xl md:text-[62px]">Let&apos;s get you ready.</h2><p className="mt-5 max-w-sm text-sm leading-7 text-white/60">GROOMIX is in Hyderabad, India. The exact street address is being confirmed; please contact Ashoka before visiting.</p>
          <Link href="/book" className="mt-8 inline-block bg-[#c9a96e] px-7 py-4 text-[10px] font-bold uppercase tracking-[.17em] text-[#11110f]">Book appointment <ArrowRight size={14} className="ml-5 inline" /></Link>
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

    </main>
  );
}
