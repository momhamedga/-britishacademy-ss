"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { verifyAdminUplink } from "@/actions/portal-auth";
import Button from "@/components/admin/ui/Button";
import FormField from "@/components/admin/ui/FormField";
import Input from "@/components/admin/ui/Input";
import {
  fadeUpReducedVariants,
  fadeUpVariants,
  useBaReducedMotion,
} from "@/components/admin/ui/motion";

function mapAdminLoginError(code?: string): string {
  if (!code) return "Something went wrong. Please try again.";
  if (code === "INVALID_ENCRYPTION_KEY") return "Incorrect password.";
  if (code === "SYSTEM_MISCONFIGURATION") {
    return "Sign-in is temporarily unavailable. Please contact the administrator.";
  }
  if (code.startsWith("Too many admin login attempts")) return code;
  return "Something went wrong. Please try again.";
}

export default function AdminLogin() {
  const [pass, setPass] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const reducedMotion = useBaReducedMotion();

  const handleLogin = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      try {
        const res = await verifyAdminUplink(pass);

        if (res.success) {
          window.location.assign('/admin/courses');
        } else {
          setError(mapAdminLoginError(res.error));
        }
      } catch (err) {
        console.error("Admin login error:", err);
        setError("Something went wrong. Please try again.");
      }
    });
  };

  return (
    <main className="ba-admin min-h-screen w-full bg-ba-surface flex flex-col items-center justify-center p-4 md:p-8">
      <motion.div
        variants={reducedMotion ? fadeUpReducedVariants : fadeUpVariants}
        initial="hidden"
        animate="visible"
        className="ba-login-card flex flex-col gap-6"
      >
        <div className="flex justify-center">
          <Image
            src="/logo.webp"
            alt="British Academy"
            width={56}
            height={56}
            priority
            className="h-14 w-14 object-contain"
          />
        </div>

        <section className="bg-white rounded-ba-lg border border-ba-border shadow-ba-md p-6 md:p-8">
          <div className="flex flex-col gap-2 mb-6">
            <h1 className="ba-h1 text-ba-text">Admin sign in</h1>
            <p className="ba-body text-ba-text-muted">
              Enter your admin password to continue.
            </p>
          </div>

          <form onSubmit={handleLogin} className="flex flex-col gap-6">
            <FormField id="admin-password" label="Password" error={error}>
              <Input
                id="admin-password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={pass}
                onChange={(event) => setPass(event.target.value)}
                hasError={Boolean(error)}
                aria-describedby={error ? "admin-password-error" : undefined}
              />
            </FormField>

            <Button type="submit" variant="primary" size="md" fullWidth loading={isPending}>
              {isPending ? "Signing in…" : "Sign in"}
            </Button>
          </form>

          <div className="mt-6 pt-6 border-t border-ba-border flex justify-center">
            <Link
              href="/"
              className="ba-label text-ba-text-muted hover:text-ba-text inline-flex h-10 items-center gap-2 rounded-ba-sm px-3"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to site</span>
            </Link>
          </div>
        </section>
      </motion.div>
    </main>
  );
}
