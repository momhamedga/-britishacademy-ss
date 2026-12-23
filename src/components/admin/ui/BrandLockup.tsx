import Image from "next/image";

export type BrandLockupVariant = "sidebar" | "topbar" | "login";

export interface BrandLockupProps {
  variant?: BrandLockupVariant;
}

export default function BrandLockup({ variant = "sidebar" }: BrandLockupProps) {
  if (variant === "login") {
    return (
      <div className="flex flex-col items-center gap-3">
        <Image
          src="/logo.webp"
          alt="British Academy"
          width={64}
          height={64}
          priority
          className="h-16 w-16 object-contain"
        />
        <span className="ba-title text-ba-navy-900 whitespace-nowrap">
          British Academy
        </span>
        <span aria-hidden="true" className="h-0.5 w-6 bg-ba-gold-500" />
      </div>
    );
  }

  if (variant === "topbar") {
    return (
      <div className="flex items-center gap-2 min-w-0">
        <Image
          src="/logo.webp"
          alt="British Academy"
          width={24}
          height={24}
          priority
          className="h-6 w-6 object-contain shrink-0"
        />
        <span className="text-sm font-semibold leading-5 text-ba-text whitespace-nowrap">
          British Academy
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 min-w-0">
      <Image
        src="/logo.webp"
        alt="British Academy"
        width={32}
        height={32}
        priority
        className="h-8 w-8 object-contain shrink-0"
      />
      <span className="ba-title text-white whitespace-nowrap">
        British Academy
      </span>
    </div>
  );
}
