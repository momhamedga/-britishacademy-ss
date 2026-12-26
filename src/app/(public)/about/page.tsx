import AboutHero from "@/components/about/AboutHero";

export const metadata = {
  title: 'About British Academy',
  description: 'Learn about the British Academy and our mission to support security and safety professionals.',
};

export default function AboutPage() {
  return (
    <main className="relative min-h-screen  overflow-hidden">
      {/* Cinematic Overlays */}
      <div className="fixed inset-0 bg-[radial-gradient(circle_at_bottom_left,#D4AF3703,transparent_50%)] pointer-events-none" />
      <div className="grain-overlay fixed inset-0 opacity-[0.02] pointer-events-none" />

      <div className="relative z-10">
        <AboutHero />
      </div>
    </main>
  );
}