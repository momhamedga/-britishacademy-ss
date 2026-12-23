import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-ba-navy-800 text-white border border-transparent hover:bg-ba-navy-700",
  secondary:
    "bg-white text-ba-text border border-ba-border hover:bg-ba-surface-2 hover:border-ba-border-strong",
  ghost:
    "bg-transparent text-ba-text-muted border border-transparent hover:bg-ba-surface-2 hover:text-ba-text",
  danger:
    "bg-ba-danger text-white border border-transparent hover:opacity-90",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 min-w-10 px-3 ba-label gap-2",
  md: "h-10 min-w-10 px-4 ba-label gap-2",
};

export function getButtonClasses({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}): string {
  return [
    "ba-interactive inline-flex items-center justify-center rounded-ba-sm font-medium whitespace-nowrap select-none cursor-pointer",
    "disabled:opacity-60 disabled:cursor-not-allowed",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth ? "w-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export default function Button({
  variant = "primary",
  size = "md",
  loading = false,
  fullWidth = false,
  disabled,
  className = "",
  type = "button",
  children,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={getButtonClasses({ variant, size, fullWidth, className })}
      {...props}
    >
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      </span>
      <span className="inline-flex items-center gap-2 whitespace-nowrap">{children}</span>
      <span aria-hidden="true" className="h-4 w-4 shrink-0" />
    </button>
  );
}
