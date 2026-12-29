"use client";

import { forwardRef, type TextareaHTMLAttributes } from "react";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { hasError = false, className = "", ...props },
  ref
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={hasError || undefined}
      className={[
        "min-h-32 w-full rounded-ba-sm bg-white border px-3 py-2 text-sm leading-5 text-ba-text font-sans resize-y",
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

export default Textarea;
