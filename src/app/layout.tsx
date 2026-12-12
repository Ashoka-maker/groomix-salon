import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GROOMIX — Men's Grooming Salon",
  description:
    "GROOMIX Men's Grooming Salon. Look Sharp. Feel Confident. Explore haircut, beard grooming and salon services.",
  icons: {
    icon: "/brand/groomix-icon.svg"
  }
};

export default function RootLayout({
  children
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
