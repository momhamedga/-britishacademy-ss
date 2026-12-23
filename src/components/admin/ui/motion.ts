import type { Variants } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

export const BA_EASE = [0.2, 0, 0, 1] as const;

export const BA_DUR = {
  fast: 0.12,
  base: 0.2,
  page: 0.32,
} as const;

export const fadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: BA_DUR.page, ease: BA_EASE },
  },
};

export const fadeUpReducedVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0 },
  },
};

export const backdropVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: BA_DUR.base, ease: BA_EASE },
  },
  exit: {
    opacity: 0,
    transition: { duration: BA_DUR.base, ease: BA_EASE },
  },
};

export const sidebarDrawerVariants: Variants = {
  hidden: { x: "-100%", opacity: 0 },
  visible: {
    x: 0,
    opacity: 1,
    transition: { duration: BA_DUR.base, ease: BA_EASE },
  },
  exit: {
    x: "-100%",
    opacity: 0,
    transition: { duration: BA_DUR.base, ease: BA_EASE },
  },
};

export const sidebarDrawerReducedVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0 } },
  exit: { opacity: 0, transition: { duration: 0 } },
};

export const inlineErrorVariants: Variants = {
  hidden: { opacity: 0, y: -4 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: BA_DUR.base, ease: BA_EASE },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: BA_DUR.base, ease: BA_EASE },
  },
};

export const inlineErrorReducedVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0 } },
  exit: { opacity: 0, transition: { duration: 0 } },
};

export function useBaReducedMotion(): boolean {
  return usePrefersReducedMotion();
}
