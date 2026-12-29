"use client";

import Link from "next/link";
import { CalendarDays, MessageCircle, Phone } from "lucide-react";
import { usePathname } from "next/navigation";

const whatsappHref = `https://wa.me/919663427720?${new URLSearchParams({
  text: "Hello GROOMIX, I’d like to know more about your services."
})}`;

export function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");

  return (
    <>
      <div className={isAdminPage ? "min-h-screen" : "min-h-screen pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0"}>
        {children}
      </div>
      {!isAdminPage && <nav
        aria-label="Quick salon actions"
        className="mobile-contact-bar fixed inset-x-0 bottom-0 z-50 grid grid-cols-3 border-t border-[#c9a96e]/40 bg-[#111110]/95 px-2 pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] text-white shadow-[0_-8px_24px_rgba(0,0,0,.25)] backdrop-blur md:hidden"
      >
        <Link href="/book" className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-sm text-[10px] font-semibold text-[#e2c98e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#e2c98e]">
          <CalendarDays size={17} aria-hidden="true" />
          <span>Book</span>
        </Link>
        <a href="tel:+919663427720" className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-sm text-[10px] font-semibold text-white/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#e2c98e]">
          <Phone size={17} aria-hidden="true" />
          <span>Call</span>
        </a>
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-sm text-[10px] font-semibold text-white/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#e2c98e]">
          <MessageCircle size={17} aria-hidden="true" />
          <span>WhatsApp</span>
        </a>
      </nav>}
    </>
  );
}
