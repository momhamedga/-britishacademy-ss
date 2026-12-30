"use client";

import dynamic from 'next/dynamic';
import CertificationsHero from "@/components/certifications/CertificationsHero";

const CertificateVerification = dynamic(() => import("@/components/certifications/CertificateVerification"), {
  loading: () => <div className="h-100 animate-pulse bg-white/40 rounded-[2.5rem] md:rounded-[4rem] border border-white m-4" />
});

export default function CertificationsPage() {
  return (
    <main className="min-h-screen overflow-x-hidden selection:bg-gold/20 bg-[#FAFAFA]">
      {/* 1. Hero Section */}
      <CertificationsHero />

      {/* 2. Verification Section */}
      <div className="flex flex-col gap-4 md:gap-16 py-8 md:py-20 relative z-10">
        <section className="px-2 md:px-8 max-w-7xl mx-auto w-full pb-32 md:pb-48 scroll-mt-32">
          <div className="relative">
            {/* Decorative Text for Desktop */}
            <div className="hidden md:block absolute -left-24 top-1/2 -translate-y-1/2 opacity-[0.03] rotate-90 text-[140px] font-black tracking-tighter text-navy select-none pointer-events-none uppercase">
              Authentic
            </div>
            <CertificateVerification />
          </div>
        </section>
      </div>

      {/* Noise Texture for Cinematic Feel */}
      <div className="grain-overlay fixed inset-0 opacity-[0.012] mix-blend-overlay pointer-events-none z-999" />
    </main>
  );
}