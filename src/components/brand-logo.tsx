import Image from "next/image";
import Link from "next/link";

type BrandLogoProps = {
  tone?: "light" | "dark";
  iconOnly?: boolean;
  className?: string;
};

export function BrandLogo({ tone = "dark", iconOnly = false, className = "" }: BrandLogoProps) {
  const src = iconOnly
    ? "/brand/groomix-icon.svg"
    : tone === "dark"
      ? "/brand/groomix-logo.svg"
      : "/brand/groomix-logo-light.svg";

  return (
    <Link href="/" aria-label="GROOMIX home" className={`inline-flex shrink-0 ${className}`}>
      <Image
        src={src}
        alt={iconOnly ? "GROOMIX" : "GROOMIX Men's Barber and Grooming Salon"}
        width={iconOnly ? 52 : 216}
        height={iconOnly ? 52 : 47}
        className="h-full w-full object-contain"
        priority
      />
    </Link>
  );
}
