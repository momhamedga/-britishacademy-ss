"use client";

import { forwardRef, type InputHTMLAttributes } from "react";
import { Calendar } from "lucide-react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = "", type, ...props },
  ref
) {
  const baseClasses = [
    "h-10 w-full rounded-ba-sm bg-white border px-3 text-sm leading-5 text-ba-text font-sans",
    "placeholder:text-ba-text-faint",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ba-focus focus-visible:border-ba-navy-800",
    "disabled:opacity-60 disabled:cursor-not-allowed",
    hasError ? "border-ba-danger" : "border-ba-border hover:border-ba-border-strong",
  ];

  if (type === "date") {
    return (
      <div className="relative w-full">
        <input
          ref={ref}
          type="date"
          aria-invalid={hasError || undefined}
          className={[
            ...baseClasses,
            "pr-10 appearance-none [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          {...props}
        />
        <Calendar
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ba-text-muted"
          aria-hidden="true"
        />
      </div>
    );
  }

  return (
    <input
      ref={ref}
      type={type}
      aria-invalid={hasError || undefined}
      className={[...baseClasses, className].filter(Boolean).join(" ")}
      {...props}
    />
  );
});

export default Input;
