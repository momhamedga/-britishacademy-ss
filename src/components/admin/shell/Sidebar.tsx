"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, BookOpen, LayoutDashboard, Award, CreditCard, Users, X } from "lucide-react";
import BrandLockup from "../ui/BrandLockup";
import Button from "../ui/Button";
import {
  backdropVariants,
  sidebarDrawerReducedVariants,
  sidebarDrawerVariants,
  useBaReducedMotion,
} from "../ui/motion";

export type AdminSection = "dashboard" | "courses" | "students" | "certificates" | "membership-cards";

interface NavItem {
  id: AdminSection;
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", href: "/admin", icon: LayoutDashboard },
  { id: "courses", label: "Courses", href: "/admin/courses", icon: BookOpen },
  { id: "students", label: "Students", href: "/admin/students", icon: Users },
  { id: "certificates", label: "Certificates", href: "/admin/certificates", icon: Award },
  { id: "membership-cards", label: "Membership cards", href: "/admin/membership-cards", icon: CreditCard },
];

export interface SidebarProps {
  current: AdminSection;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function SidebarContent({
  current,
  onNavigate,
  showCloseButton = false,
  onClose,
}: {
  current: AdminSection;
  onNavigate?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-ba-navy-900">
      <div className="flex h-16 items-center justify-between px-6 border-b border-ba-navy-700">
        <Link
          href="/admin"
          onClick={onNavigate}
          aria-label="British Academy"
          className="inline-flex h-10 items-center rounded-ba-sm"
        >
          <BrandLockup variant="sidebar" />
        </Link>
        {showCloseButton && onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={onClose}
            aria-label="Close navigation"
            className="text-white hover:bg-ba-navy-700 px-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <nav aria-label="Admin navigation" className="flex-1 py-4 px-3 flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const isActive = current === item.id;
          const Icon = item.icon;
          return (
            <Link
              key={item.id}
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? "page" : undefined}
              className={[
                "ba-label flex h-10 items-center gap-3 rounded-ba-sm px-3",
                isActive ? "ba-nav-active" : "ba-nav-inactive",
              ].join(" ")}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-ba-navy-700">
        <Link
          href="/"
          onClick={onNavigate}
          className="ba-label ba-nav-inactive flex h-10 items-center gap-3 rounded-ba-sm px-3"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back to site</span>
        </Link>
      </div>
    </div>
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Sidebar({
  current,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const reducedMotion = useBaReducedMotion();
  const drawerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const drawer = drawerRef.current;
    const focusables = drawer
      ? Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      : [];
    focusables[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseMobile();
        return;
      }

      if (event.key === "Tab" && drawer) {
        const items = Array.from(
          drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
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
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      <aside className="hidden md:block md:w-60 md:shrink-0 md:sticky md:top-0 md:h-screen bg-ba-navy-900">
        <SidebarContent current={current} />
      </aside>

      <AnimatePresence>
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              key="sidebar-backdrop"
              variants={backdropVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={onCloseMobile}
              aria-hidden="true"
              className="fixed inset-0 bg-ba-navy-900/50"
            />
            <motion.div
              key="sidebar-drawer"
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label="Admin navigation"
              variants={
                reducedMotion
                  ? sidebarDrawerReducedVariants
                  : sidebarDrawerVariants
              }
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-y-0 left-0 w-60 max-w-full shadow-ba-md"
            >
              <SidebarContent
                current={current}
                onNavigate={onCloseMobile}
                showCloseButton
                onClose={onCloseMobile}
              />
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
