"use client";

import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  inlineErrorReducedVariants,
  inlineErrorVariants,
  useBaReducedMotion,
} from "./motion";

export interface FormFieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}

export default function FormField({
  id,
  label,
  hint,
  error,
  children,
}: FormFieldProps) {
  const reducedMotion = useBaReducedMotion();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedByToken = error ? errorId : hint ? hintId : undefined;

  let control = children;
  if (isValidElement(children)) {
    const child = children as ReactElement<Record<string, unknown>>;
    const matchesControl =
      typeof child.type === "string" || child.props.id === id;
    if (matchesControl) {
      const existing = typeof child.props["aria-describedby"] === "string"
        ? child.props["aria-describedby"].trim()
        : "";
      const merged = [existing, describedByToken]
        .filter((token, index, arr) => Boolean(token) && arr.indexOf(token) === index)
        .join(" ");
      const injected: Record<string, unknown> = {};
      if (merged) injected["aria-describedby"] = merged;
      if (error) injected["aria-invalid"] = true;
      control = cloneElement(child, injected);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="ba-label text-ba-text">
        {label}
      </label>
      {control}
      {hint && !error && (
        <p id={hintId} className="ba-body text-ba-text-muted">
          {hint}
        </p>
      )}
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p
            key="field-error"
            id={errorId}
            role="alert"
            variants={reducedMotion ? inlineErrorReducedVariants : inlineErrorVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="ba-body text-ba-danger"
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
