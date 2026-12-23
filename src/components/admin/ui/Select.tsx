"use client";

import { forwardRef, type SelectHTMLAttributes } from "react";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { hasError = false, className = "", children, ...props },
  ref
) {
  return (
    <select
      ref={ref}
      aria-invalid={hasError || undefined}
      className={[
        "h-10 w-full rounded-ba-sm bg-white border px-3 text-sm leading-5 text-ba-text cursor-pointer",
        "disabled:opacity-60 disabled:cursor-not-allowed",
        hasError ? "border-ba-danger" : "border-ba-border hover:border-ba-border-strong",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </select>
  );
});

export default Select;
