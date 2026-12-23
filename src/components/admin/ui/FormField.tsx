"use client";

import type { ReactNode } from "react";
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

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="ba-label text-ba-text">
        {label}
      </label>
      {children}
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
