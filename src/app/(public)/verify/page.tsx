import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import Button from "@/components/admin/ui/Button";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import { getClientIpFromHeaders } from "@/lib/rate-limit";
import {
  executePublicVerifyLookup,
  normalizeVerifyCode,
  normalizeVerifyType,
  type PublicCardRow,
  type PublicCertificateRow,
  type VerificationLockoutRecord,
} from "@/lib/public-verify";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const hasCode = Boolean(params.code?.trim());
  return {
    title: "Verify Credential | British Academy",
    description: "Verify British Academy certificates and membership cards.",
    robots: hasCode ? { index: false, follow: false } : { index: true, follow: true },
  };
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDateUtc(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export default async function PublicVerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; type?: string }>;
}) {
  const params = await searchParams;
  const rawCode = params.code ?? "";
  const lookupType = normalizeVerifyType(params.type);
  const clientIp = getClientIpFromHeaders(await headers());

  const result = await executePublicVerifyLookup(rawCode, lookupType, {
    isAdmin: isAdminAuthorized,
    getLockout: async () => {
      try {
        const rows = await sql`
          SELECT wrong_count, window_started_at::text AS window_started_at,
                 blocked_until::text AS blocked_until
          FROM public.verification_lockouts
          WHERE client_ip = ${clientIp}
          LIMIT 1
        `;
        return (rows[0] as VerificationLockoutRecord | undefined) ?? null;
      } catch {
        return null;
      }
    },
    saveLockout: async (next) => {
      try {
        await sql`
          INSERT INTO public.verification_lockouts
            (client_ip, wrong_count, window_started_at, blocked_until, updated_at)
          VALUES
            (${clientIp}, ${next.wrong_count}, ${next.window_started_at}::timestamptz,
             ${next.blocked_until}::timestamptz, NOW())
          ON CONFLICT (client_ip) DO UPDATE
          SET wrong_count = EXCLUDED.wrong_count,
              window_started_at = EXCLUDED.window_started_at,
              blocked_until = EXCLUDED.blocked_until,
              updated_at = NOW()
        `;
      } catch (err) {
        console.error("VERIFICATION_LOCKOUT_SAVE_FAILED", err);
      }
    },
    findCertificate: async (code) => {
      try {
        const rows = await sql`
          SELECT cert.certificate_code,
                 COALESCE(s.name, cert.holder_name) AS holder_name,
                 COALESCE(cert.course_name, c.title, 'Certificate') AS course_name,
                 cert.holder_institution, cert.trainer_name, cert.hours,
                 cert.result, cert.location,
                 cert.issued_at::text AS issued_at,
                 cert.revoked_at::text AS revoked_at,
                 cert.revoked_reason,
                 cert.archived_at::text AS archived_at
          FROM public.certificates cert
          LEFT JOIN public.students s ON s.id = cert.student_id
          LEFT JOIN public.courses c ON c.id = cert.course_id
          WHERE upper(cert.certificate_code) = ${code}
          LIMIT 1
        `;
        return (rows[0] as PublicCertificateRow | undefined) ?? null;
      } catch {
        return null;
      }
    },
    findCard: async (code) => {
      try {
        const rows = await sql`
          SELECT mc.card_code,
                 COALESCE(s.name, mc.holder_name) AS holder_name,
                 mc.holder_institution,
                 mc.programme,
                 mc.photo_url,
                 mc.member_since::text AS member_since,
                 mc.validity_end::text AS validity_end,
                 mc.issued_at::text AS issued_at,
                 mc.revoked_at::text AS revoked_at,
                 mc.revoked_reason,
                 mc.archived_at::text AS archived_at
          FROM public.membership_cards mc
          LEFT JOIN public.students s ON s.id = mc.student_id
          WHERE upper(mc.card_code) = ${code}
          LIMIT 1
        `;
        return (rows[0] as PublicCardRow | undefined) ?? null;
      } catch {
        return null;
      }
    },
    logLookup: async (entry) => {
      try {
        await sql`
          INSERT INTO public.credential_verification_logs
            (code_normalized, lookup_type, outcome, client_ip)
          VALUES
            (${entry.codeNormalized}, ${entry.lookupType}, ${entry.outcome}, ${clientIp})
        `;
      } catch (err) {
        console.error("VERIFICATION_LOG_FAILED", err);
      }
    },
  });

  const normalizedInput = normalizeVerifyCode(rawCode);

  return (
    <main className="min-h-screen bg-ba-surface px-4 pt-28 pb-16 md:px-8 md:pt-32">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold text-ba-navy-900">Verify a credential</h1>
          <p className="text-sm text-ba-text-muted">
            Enter a British Academy certificate code or membership card number to check its current status.
          </p>
        </header>

        <section className="rounded-ba-md border border-ba-border bg-white p-6 shadow-ba-sm">
          <form method="GET" action="/verify" className="flex flex-col gap-4">
            <fieldset className="flex flex-wrap gap-3">
              <legend className="mb-2 text-sm font-medium text-ba-text">Credential type</legend>
              {[
                { value: "all", label: "Any credential" },
                { value: "certificate", label: "Certificate" },
                { value: "membership-card", label: "Membership card" },
              ].map((option) => (
                <label
                  key={option.value}
                  className="inline-flex h-10 items-center gap-2 rounded-ba-sm border border-ba-border bg-white px-3 text-sm font-sans text-ba-text cursor-pointer has-[:checked]:border-ba-navy-800 has-[:checked]:bg-ba-gold-200 has-[:checked]:font-medium has-[:checked]:text-ba-navy-900 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ba-focus"
                >
                  <input
                    type="radio"
                    name="type"
                    value={option.value}
                    defaultChecked={lookupType === option.value}
                    className="h-4 w-4 accent-ba-navy-800"
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </fieldset>

            <div className="flex flex-col gap-2">
              <label htmlFor="verify-code" className="text-sm font-medium text-ba-text">
                Credential code
              </label>
              <input
                id="verify-code"
                name="code"
                type="text"
                required
                maxLength={128}
                defaultValue={normalizedInput}
                placeholder="e.g. BA-CERT-XXXX"
                className="h-10 rounded-ba-sm border border-ba-border bg-white px-3 text-sm font-sans text-ba-text placeholder:text-ba-text-faint hover:border-ba-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ba-focus focus-visible:border-ba-navy-800"
              />
            </div>

            <Button type="submit" variant="primary" size="md" fullWidth>
              Verify code
            </Button>
          </form>
        </section>

        {result.outcome === "locked_out" && (
          <section role="alert" className="rounded-ba-md border border-ba-danger/40 bg-ba-danger/10 p-6">
            <h2 className="text-lg font-semibold text-ba-danger">Verification temporarily locked</h2>
            <p className="mt-1 text-sm text-ba-danger">{result.message}</p>
          </section>
        )}

        {result.outcome === "not_found" && (
          <section role="status" className="rounded-ba-md border border-ba-border bg-white p-6">
            <h2 className="text-lg font-semibold text-ba-text">Not found</h2>
            <p className="mt-1 text-sm text-ba-text-muted">{result.message}</p>
          </section>
        )}

        {result.outcome === "archived" && (
          <section role="status" className="rounded-ba-md border border-ba-warning/50 bg-white p-6">
            <h2 className="text-lg font-semibold text-ba-warning">Not valid (Archived)</h2>
            <p className="mt-1 text-sm text-ba-text">{result.message}</p>
          </section>
        )}

        {(result.outcome === "valid" || result.outcome === "revoked") && result.kind === "certificate" && (
          <section className="rounded-ba-md border border-ba-border bg-white p-6 shadow-ba-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-ba-border pb-4">
              <div>
                <h2 className="text-lg font-semibold text-ba-text">{result.holderName}</h2>
                <p className="text-sm text-ba-text-muted">{result.code}</p>
              </div>
              <span
                className={
                  result.outcome === "valid"
                    ? "rounded-ba-sm border border-ba-success/40 bg-ba-success/10 px-3 py-1 text-sm font-medium text-ba-success"
                    : "rounded-ba-sm border border-ba-danger/40 bg-ba-danger/10 px-3 py-1 text-sm font-medium text-ba-danger"
                }
              >
                {result.outcome === "valid" ? "Valid" : "Revoked"}
              </span>
            </div>

            {result.outcome === "revoked" && (
              <div className="mb-4 rounded-ba-sm border border-ba-danger/40 bg-ba-danger/10 p-3 text-sm text-ba-danger">
                <p>Revoked on {formatDateUtc(result.revokedAt)}.</p>
                {result.revokedReason && <p className="mt-1">Reason: {result.revokedReason}</p>}
              </div>
            )}

            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="font-medium text-ba-text-muted">Course</dt><dd className="text-ba-text">{result.courseName}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Institution</dt><dd className="text-ba-text">{result.institution || "Not recorded"}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Trainer</dt><dd className="text-ba-text">{result.trainerName || "Not recorded"}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Hours</dt><dd className="text-ba-text">{result.hours ?? "Not recorded"}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Result</dt><dd className="text-ba-text">{result.result || "Not recorded"}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Location</dt><dd className="text-ba-text">{result.location || "Not recorded"}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Issue date</dt><dd className="text-ba-text">{formatDateUtc(result.issuedAt)}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Certificate code</dt><dd className="text-ba-text">{result.code}</dd></div>
            </dl>
          </section>
        )}

        {(result.outcome === "valid" || result.outcome === "revoked") && result.kind === "membership-card" && (
          <section className="rounded-ba-md border border-ba-border bg-white p-6 shadow-ba-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-ba-border pb-4">
              <div className="flex items-center gap-4">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-ba-sm border border-ba-border bg-ba-surface-2">
                  <Image
                    src={result.photoUrl || "/logo.webp"}
                    alt={result.holderName}
                    fill
                    sizes="64px"
                    className={result.photoUrl ? "object-cover" : "object-contain p-2"}
                  />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-ba-text">{result.holderName}</h2>
                  <p className="text-sm text-ba-text-muted">{result.licenceNumber}</p>
                </div>
              </div>
              <span
                className={
                  result.outcome === "valid"
                    ? "rounded-ba-sm border border-ba-success/40 bg-ba-success/10 px-3 py-1 text-sm font-medium text-ba-success"
                    : "rounded-ba-sm border border-ba-danger/40 bg-ba-danger/10 px-3 py-1 text-sm font-medium text-ba-danger"
                }
              >
                {result.outcome === "valid" ? "Valid" : "Revoked"}
              </span>
            </div>

            {result.outcome === "revoked" && (
              <div className="mb-4 rounded-ba-sm border border-ba-danger/40 bg-ba-danger/10 p-3 text-sm text-ba-danger">
                <p>Revoked on {formatDateUtc(result.revokedAt)}.</p>
                {result.revokedReason && <p className="mt-1">Reason: {result.revokedReason}</p>}
              </div>
            )}

            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="font-medium text-ba-text-muted">Programme</dt><dd className="text-ba-text">{result.programme}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Licence number</dt><dd className="text-ba-text">{result.licenceNumber}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Member since</dt><dd className="text-ba-text">{formatDateUtc(result.memberSince)}</dd></div>
              <div><dt className="font-medium text-ba-text-muted">Valid until</dt><dd className="text-ba-text">{formatDateUtc(result.validUntil)}</dd></div>
            </dl>
          </section>
        )}
      </div>
    </main>
  );
}
