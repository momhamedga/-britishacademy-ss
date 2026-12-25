"use client";

import { forwardRef, type InputHTMLAttributes } from "react";
import DateInput from "./DateInput";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = "", type, ...props },
  ref
) {
  if (type === "date") {
    return <DateInput ref={ref} hasError={hasError} className={className} {...props} />;
  }

  return (
    <input
      ref={ref}
      type={type}
      aria-invalid={hasError || undefined}
      className={[
        "h-10 w-full rounded-ba-sm bg-white border px-3 text-sm leading-5 text-ba-text font-sans",
        "placeholder:text-ba-text-faint",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ba-focus focus-visible:border-ba-navy-800",
        "disabled:opacity-60 disabled:cursor-not-allowed",
        hasError ? "border-ba-danger" : "border-ba-border hover:border-ba-border-strong",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    />
  );
});

export default Input;
