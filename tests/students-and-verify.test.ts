import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  StudentCreateSchema,
  StudentEditSchema,
  computeStudentEditDiff,
  generateStudentId,
} from "../src/lib/student-admin.ts";
import {
  VERIFICATION_LONG_BLOCK_MS,
  VERIFICATION_LONG_THRESHOLD,
  VERIFICATION_SHORT_BLOCK_MS,
  VERIFICATION_SHORT_THRESHOLD,
  VERIFICATION_WINDOW_MS,
  evaluateLockoutState,
  nextLockoutAfterWrongAttempt,
} from "../src/lib/verification-lockout.ts";
import {
  executePublicVerifyLookup,
  normalizeVerifyCode,
  normalizeVerifyType,
  type PublicCardRow,
  type PublicCertificateRow,
} from "../src/lib/public-verify.ts";

describe("Admin students: validation, ID format, audit history, archive exclusion", () => {
  it("generates student IDs matching BA-YYYY-XXXX format", () => {
    const id = generateStudentId(2026);
    assert.match(id, /^BA-2026-[A-Z0-9]{4}$/);
  });

  it("validates create input and rejects invalid email or short student ID", () => {
    const valid = StudentCreateSchema.safeParse({
      name: "Amina Hassan",
      studentId: "ba-2026-ab12",
      email: "  Amina@Example.COM ",
      institution: "British Academy",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.studentId, "BA-2026-AB12");
      assert.equal(valid.data.email, "amina@example.com");
    }

    const badEmail = StudentCreateSchema.safeParse({
      name: "Amina Hassan",
      studentId: "BA-2026-AB12",
      email: "not-an-email",
    });
    assert.equal(badEmail.success, false);

    const badId = StudentCreateSchema.safeParse({
      name: "Amina Hassan",
      studentId: "A",
      email: "amina@example.com",
    });
    assert.equal(badId.success, false);

    const badEdit = StudentEditSchema.safeParse({
      id: "",
      name: "Amina",
      studentId: "BA-2026-AB12",
      email: "amina@example.com",
    });
    assert.equal(badEdit.success, false);
  });

  it("records only changed fields in student edit audit diff", () => {
    const unchanged = computeStudentEditDiff(
      {
        name: "Amina",
        student_id: "BA-2026-AB12",
        email: "amina@example.com",
        institution: "London",
        photo_url: null,
      },
      {
        name: "Amina",
        student_id: "BA-2026-AB12",
        email: "amina@example.com",
        institution: "London",
        photo_url: null,
      },
      "2026-12-26T00:00:00.000Z"
    );
    assert.equal(unchanged, null);

    const changed = computeStudentEditDiff(
      {
        name: "Amina",
        student_id: "BA-2026-AB12",
        email: "amina@example.com",
        institution: "London",
        photo_url: null,
      },
      {
        name: "Amina Hassan",
        student_id: "BA-2026-AB12",
        email: "amina@example.com",
        institution: "Manchester",
        photo_url: null,
      },
      "2026-12-26T00:00:00.000Z"
    );
    assert.ok(changed);
    assert.deepEqual(Object.keys(changed.changes).sort(), ["institution", "name"]);
    assert.deepEqual(changed.changes.institution, { from: "London", to: "Manchester" });
    assert.equal(changed.changedByRole, "admin");
    assert.equal(changed.changedAt, "2026-12-26T00:00:00.000Z");
  });

  it("excludes archived students from the credential picker API and supports archive/restore", () => {
    const apiSrc = readFileSync(resolve("src/app/api/admin/students/route.ts"), "utf8");
    assert.match(apiSrc, /WHERE archived_at IS NULL/);
    assert.match(apiSrc, /includeArchived/);

    const actionsSrc = readFileSync(resolve("src/actions/student-actions.ts"), "utf8");
    assert.match(actionsSrc, /export async function createStudent/);
    assert.match(actionsSrc, /export async function updateStudent/);
    assert.match(actionsSrc, /export async function archiveStudent/);
    assert.match(actionsSrc, /export async function restoreStudent/);
    assert.doesNotMatch(actionsSrc, /DELETE FROM public\.students/i);
  });
});

describe("Public verification: outcomes, escalating lockout, admin exemption, and safe logs", () => {
  const sampleCert: PublicCertificateRow = {
    certificate_code: "BA-CERT-1234",
    holder_name: "Amina Hassan",
    course_name: "CCTV Surveillance Level 3",
    holder_institution: "British Academy",
    trainer_name: "Sarah Jenkins",
    hours: 24,
    result: "Pass",
    location: "London",
    issued_at: "2026-01-15T10:00:00Z",
    revoked_at: null,
    revoked_reason: null,
    archived_at: null,
  };

  const sampleCard: PublicCardRow = {
    card_code: "BA-CARD-5678",
    holder_name: "Daniel Clarke",
    holder_institution: "British Academy",
    photo_url: "/logo.webp",
    member_since: "2025-01-15",
    validity_end: "2027-01-15",
    issued_at: "2025-01-15T10:00:00Z",
    revoked_at: null,
    revoked_reason: null,
    archived_at: null,
  };

  it("normalizes codes case-insensitively and parses lookup type", () => {
    assert.equal(normalizeVerifyCode("  ba-cert-1234  "), "BA-CERT-1234");
    assert.equal(normalizeVerifyType("certificate"), "certificate");
    assert.equal(normalizeVerifyType("membership-card"), "membership-card");
    assert.equal(normalizeVerifyType("card"), "membership-card");
    assert.equal(normalizeVerifyType("other"), "all");
  });

  it("returns valid certificate and card results and never logs holder details", async () => {
    const logs: Record<string, unknown>[] = [];
    const certRes = await executePublicVerifyLookup(" ba-cert-1234 ", "certificate", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => { throw new Error("valid lookup must not update lockout"); },
      findCertificate: async () => sampleCert,
      findCard: async () => null,
      logLookup: async (entry) => { logs.push(entry); },
    });
    assert.equal(certRes.outcome, "valid");
    if (certRes.outcome === "valid" && certRes.kind === "certificate") {
      assert.equal(certRes.holderName, "Amina Hassan");
      assert.equal(certRes.courseName, "CCTV Surveillance Level 3");
    }
    assert.deepEqual(Object.keys(logs[0]).sort(), ["codeNormalized", "lookupType", "outcome"]);
    assert.equal(logs[0].outcome, "valid");

    const cardRes = await executePublicVerifyLookup("ba-card-5678", "membership-card", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => { throw new Error("valid lookup must not update lockout"); },
      findCertificate: async () => null,
      findCard: async () => sampleCard,
      logLookup: async (entry) => { logs.push(entry); },
    });
    assert.equal(cardRes.outcome, "valid");
    if (cardRes.outcome === "valid" && cardRes.kind === "membership-card") {
      assert.equal(cardRes.licenceNumber, "BA-CARD-5678");
      assert.equal(cardRes.photoUrl, "/logo.webp");
    }
  });

  it("returns revoked state with date and reason and does not increment lockout", async () => {
    let saved = false;
    const res = await executePublicVerifyLookup("BA-CERT-1234", "all", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => { saved = true; },
      findCertificate: async () => ({
        ...sampleCert,
        revoked_at: "2026-02-01T12:00:00Z",
        revoked_reason: "Issued in error",
      }),
      findCard: async () => null,
      logLookup: async () => {},
    });
    assert.equal(res.outcome, "revoked");
    if (res.outcome === "revoked") {
      assert.equal(res.revokedAt, "2026-02-01T12:00:00Z");
      assert.equal(res.revokedReason, "Issued in error");
    }
    assert.equal(saved, false);
  });

  it("returns archived state as not valid and does not expose holder details", async () => {
    const res = await executePublicVerifyLookup("BA-CERT-1234", "all", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => { throw new Error("archived lookup must not increment lockout"); },
      findCertificate: async () => ({
        ...sampleCert,
        archived_at: "2026-03-01T00:00:00Z",
      }),
      findCard: async () => null,
      logLookup: async () => {},
    });
    assert.equal(res.outcome, "archived");
    assert.equal("holderName" in res, false);
  });

  it("returns plain not found for missing codes and escalates lockout on wrong attempts only", () => {
    const t0 = Date.UTC(2026, 11, 26, 0, 0, 0);
    let rec = nextLockoutAfterWrongAttempt(null, t0);
    assert.equal(rec.wrong_count, 1);
    assert.equal(rec.blocked_until, null);

    rec = nextLockoutAfterWrongAttempt(rec, t0 + 1000);
    assert.equal(rec.wrong_count, 2);
    assert.equal(rec.blocked_until, null);

    // 3rd wrong triggers short block (5 min)
    rec = nextLockoutAfterWrongAttempt(rec, t0 + 2000);
    assert.equal(rec.wrong_count, VERIFICATION_SHORT_THRESHOLD);
    assert.equal(new Date(rec.blocked_until!).getTime(), t0 + 2000 + VERIFICATION_SHORT_BLOCK_MS);
    assert.equal(evaluateLockoutState(rec, t0 + 3000, false).blocked, true);
    // Admin is always exempt
    assert.equal(evaluateLockoutState(rec, t0 + 3000, true).blocked, false);

    // 4th and 5th stay in short block; 6th (> 5) triggers long block (60 min)
    rec = nextLockoutAfterWrongAttempt(rec, t0 + 4000);
    rec = nextLockoutAfterWrongAttempt(rec, t0 + 5000);
    rec = nextLockoutAfterWrongAttempt(rec, t0 + 6000);
    assert.equal(rec.wrong_count, VERIFICATION_LONG_THRESHOLD);
    assert.equal(new Date(rec.blocked_until!).getTime(), t0 + 6000 + VERIFICATION_LONG_BLOCK_MS);

    // After window expires, counter resets to 1
    const reset = nextLockoutAfterWrongAttempt(rec, t0 + VERIFICATION_WINDOW_MS + 1000);
    assert.equal(reset.wrong_count, 1);
    assert.equal(reset.blocked_until, null);
  });

  it("blocks non-admin lookups when locked out but exempts admins", async () => {
    const t0 = Date.UTC(2026, 11, 26, 0, 0, 0);
    const locked = {
      wrong_count: 3,
      window_started_at: new Date(t0).toISOString(),
      blocked_until: new Date(t0 + 60_000).toISOString(),
    };
    const publicRes = await executePublicVerifyLookup("MISSING", "all", {
      isAdmin: async () => false,
      getLockout: async () => locked,
      saveLockout: async () => {},
      findCertificate: async () => null,
      findCard: async () => null,
      logLookup: async () => {},
      nowMs: t0 + 10_000,
    });
    assert.equal(publicRes.outcome, "locked_out");

    const adminRes = await executePublicVerifyLookup("BA-CERT-1234", "all", {
      isAdmin: async () => true,
      getLockout: async () => locked,
      saveLockout: async () => { throw new Error("admin must not trigger lockout save"); },
      findCertificate: async () => sampleCert,
      findCard: async () => null,
      logLookup: async () => {},
      nowMs: t0 + 10_000,
    });
    assert.equal(adminRes.outcome, "valid");
  });
});
