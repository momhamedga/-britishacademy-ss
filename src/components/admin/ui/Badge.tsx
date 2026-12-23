import type { ReactNode } from "react";

export type BadgeVariant = "neutral" | "gold" | "success" | "warning" | "danger" | "info";

export interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-ba-surface-2 text-ba-text-muted border-ba-border",
  gold: "bg-ba-gold-200 text-ba-navy-900 border-ba-gold-500",
  success: "bg-ba-surface-2 text-ba-success border-ba-border",
  warning: "bg-ba-surface-2 text-ba-warning border-ba-border",
  danger: "bg-ba-surface-2 text-ba-danger border-ba-border",
  info: "bg-ba-surface-2 text-ba-info border-ba-border",
};

export default function Badge({
  variant = "neutral",
  children,
  className = "",
}: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-ba-sm border px-2 py-1 text-xs font-medium leading-none whitespace-nowrap",
        VARIANT_CLASSES[variant],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}
