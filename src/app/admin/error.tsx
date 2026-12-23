"use client";

export default function AdminError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h2 className="text-xl font-bold">Something went wrong loading the admin panel.</h2>
      <button
        type="button"
        onClick={() => reset()}
        className="px-5 py-2.5 rounded-lg bg-navy text-white font-semibold"
      >
        Try again
      </button>
    </main>
  );
}
