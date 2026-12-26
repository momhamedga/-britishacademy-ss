"use client";

import Button from "@/components/admin/ui/Button";

export default function AdminError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="ba-admin min-h-screen flex flex-col items-center justify-center gap-4 bg-ba-surface p-6 text-center">
      <h2 className="ba-h1 text-ba-text">Something went wrong while loading the admin panel.</h2>
      <p className="ba-body text-ba-text-muted">Please try again or return to the dashboard.</p>
      <Button variant="primary" size="md" onClick={() => reset()}>
        Try again
      </Button>
    </main>
  );
}
