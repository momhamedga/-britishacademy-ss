"use client";

import { Target } from 'lucide-react';
import PageHero from '@/components/shared/PageHero';

export default function CertificationsHero() {
  return (
    <PageHero
      icon={Target}
      eyebrow="Certifications"
      title="Our Professional"
      highlight="Certifications"
      description="View and verify certificates issued by the British Academy."
    />
  );
}
