"use client";

import { useTransition } from "react";
import { Menu, LogOut } from "lucide-react";
import { logoutAdmin } from "@/actions/portal-auth";
import BrandLockup from "../ui/BrandLockup";
import Button from "../ui/Button";
import type { AdminSection } from "./Sidebar";

const SECTION_LABELS: Record<AdminSection, string> = {
  dashboard: "Dashboard",
  courses: "Courses",
  students: "Students",
  certificates: "Certificates",
  "membership-cards": "Membership cards",
};

export interface TopBarProps {
  current: AdminSection;
  hideSectionLabel?: boolean;
  onOpenMobile: () => void;
}

export default function TopBar({
  current,
  hideSectionLabel = false,
  onOpenMobile,
}: TopBarProps) {
  const [isPending, startTransition] = useTransition();

  const handleSignOut = () => {
    startTransition(async () => {
      const res = await logoutAdmin();
      if (res.success) {
        window.location.assign("/admin/login");
      }
    });
  };

  return (
    <header className="h-16 bg-white border-b border-ba-border px-3 md:px-8 flex items-center justify-between gap-2 md:gap-4 sticky top-0 z-30">
      <div className="flex items-center gap-2 md:gap-3 min-w-0 flex-1">
        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={onOpenMobile}
          aria-label="Open navigation"
          className="md:hidden px-2 shrink-0"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>
        <div className="flex items-center gap-2 min-w-0">
          <div className="md:hidden min-w-0">
            <BrandLockup variant="topbar" />
          </div>
          {!hideSectionLabel && (
            <>
              <span className="hidden sm:inline md:hidden text-ba-text-faint shrink-0" aria-hidden="true">
                /
              </span>
              <span className="hidden sm:inline md:hidden ba-label text-ba-text truncate">
                {SECTION_LABELS[current]}
              </span>
            </>
          )}
        </div>
      </div>

      <Button
        variant="secondary"
        size="md"
        loading={isPending}
        onClick={handleSignOut}
        aria-label="Sign out"
        className="shrink-0 px-2.5 md:px-4"
      >
        <LogOut className="h-4 w-4 md:hidden" aria-hidden="true" />
        <span className="hidden md:inline">Sign out</span>
      </Button>
    </header>
  );
}
