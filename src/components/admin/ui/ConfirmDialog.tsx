"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Button from "./Button";
import {
  backdropVariants,
  fadeUpReducedVariants,
  fadeUpVariants,
  useBaReducedMotion,
} from "./motion";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  cancelLabel?: string;
  confirmLabel: string;
  loading?: boolean;
  error?: string | null;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function ConfirmDialog({
  open,
  title,
  body,
  cancelLabel = "Cancel",
  confirmLabel,
  loading = false,
  error = null,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const reducedMotion = useBaReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const dialog = dialogRef.current;
    const focusables = dialog
      ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      : [];
    focusables[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) {
        event.preventDefault();
        onCancel();
        return;
      }

      if (event.key === "Tab" && dialog) {
        const items = Array.from(
          dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus();
    };
  }, [open, loading, onCancel]);

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            key="confirm-backdrop"
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => {
              if (!loading) onCancel();
            }}
            aria-hidden="true"
            className="fixed inset-0 bg-ba-navy-900/50"
          />
          <motion.div
            key="confirm-panel"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-body"
            variants={reducedMotion ? fadeUpReducedVariants : fadeUpVariants}
            initial="hidden"
            animate="visible"
            exit="hidden"
            className="relative z-10 w-full max-w-md rounded-ba-lg border border-ba-border bg-white p-6 shadow-ba-md"
          >
            <div className="flex flex-col gap-2">
              <h2 id="confirm-dialog-title" className="ba-title text-ba-text">
                {title}
              </h2>
              <p id="confirm-dialog-body" className="ba-body text-ba-text-muted">
                {body}
              </p>
              {children ? <div className="mt-2">{children}</div> : null}
              {error ? (
                <p role="alert" className="ba-body text-ba-danger mt-2">
                  {error}
                </p>
              ) : null}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                size="md"
                disabled={loading}
                onClick={onCancel}
              >
                {cancelLabel}
              </Button>
              <Button
                variant="danger"
                size="md"
                loading={loading}
                onClick={onConfirm}
              >
                {confirmLabel}
              </Button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
