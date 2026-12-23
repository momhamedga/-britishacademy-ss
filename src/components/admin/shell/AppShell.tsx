"use client";

import { useCallback, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import Sidebar, { type AdminSection } from "./Sidebar";
import TopBar from "./TopBar";
import {
  fadeUpReducedVariants,
  fadeUpVariants,
  useBaReducedMotion,
} from "../ui/motion";

export interface AppShellProps {
  current: AdminSection;
  hideSectionLabel?: boolean;
  children: ReactNode;
}

export default function AppShell({
  current,
  hideSectionLabel = false,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const reducedMotion = useBaReducedMotion();

  const openMobile = useCallback(() => setMobileOpen(true), []);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  return (
    <div className="ba-admin min-h-screen flex bg-ba-surface text-ba-text">
      <Sidebar
        current={current}
        mobileOpen={mobileOpen}
        onCloseMobile={closeMobile}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          current={current}
          hideSectionLabel={hideSectionLabel}
          onOpenMobile={openMobile}
        />

        <main className="flex-1 p-4 md:p-8">
          <motion.div
            variants={reducedMotion ? fadeUpReducedVariants : fadeUpVariants}
            initial="hidden"
            animate="visible"
            className="ba-content"
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}
