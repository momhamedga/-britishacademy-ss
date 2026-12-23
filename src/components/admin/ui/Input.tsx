"use client";

import { forwardRef, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = "", ...props },
  ref
) {
  return (
    <input
      ref={ref}
      aria-invalid={hasError || undefined}
      className={[
        "h-10 w-full rounded-ba-sm bg-white border px-3 text-sm leading-5 text-ba-text",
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
