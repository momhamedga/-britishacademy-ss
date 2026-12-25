"use client";

import { useTransition } from "react";
import { Menu } from "lucide-react";
import { logoutAdmin } from "@/actions/portal-auth";
import BrandLockup from "../ui/BrandLockup";
import Button from "../ui/Button";
import type { AdminSection } from "./Sidebar";

const SECTION_LABELS: Record<AdminSection, string> = {
  dashboard: "Dashboard",
  courses: "Courses",
  students: "Students",
  certificates: "Certificates",
  "membership-cards": "Membership Cards",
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
    <header className="h-16 bg-white border-b border-ba-border px-4 md:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation"
          className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-ba-sm text-ba-text hover:bg-ba-surface-2 cursor-pointer"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2 min-w-0">
          <div className="md:hidden">
            <BrandLockup variant="topbar" />
          </div>
          {!hideSectionLabel && (
            <>
              <span className="hidden sm:inline md:hidden text-ba-text-faint" aria-hidden="true">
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
      >
        Sign out
      </Button>
    </header>
  );
}
