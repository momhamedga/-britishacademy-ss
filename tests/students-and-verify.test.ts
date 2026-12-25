import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  StudentCreateSchema,
  createInMemoryStudentWorkflow,
  generateStudentId,
} from "../src/lib/student-admin.ts";
import {
  VERIFICATION_LONG_BLOCK_MS,
  VERIFICATION_LONG_THRESHOLD,
  VERIFICATION_SHORT_BLOCK_MS,
  VERIFICATION_SHORT_THRESHOLD,
  VERIFICATION_WINDOW_MS,
  evaluateLockoutState,
  executePublicVerifyLookup,
  nextLockoutAfterWrongAttempt,
  normalizeVerifyCode,
  normalizeVerifyType,
  type PublicCardRow,
  type PublicCertificateRow,
} from "../src/lib/public-verify.ts";

describe("Admin students: create, unique constraints, edit history, archive/restore, picker exclusion", () => {
  it("generates student IDs matching BA-YYYY-XXXX format", () => {
    const id = generateStudentId(2026);
    assert.match(id, /^BA-2026-[A-Z0-9]{4}$/);
  });

  it("enforces unique student ID & email and rejects invalid email on create", () => {
    const store = createInMemoryStudentWorkflow();
    const created = store.create({
      name: "Amina Hassan",
      studentId: "ba-2026-ab12",
      email: "  Amina@Example.COM ",
      institution: "British Academy",
    });
    assert.equal(created.success, true);
    if (created.success) {
      assert.equal(created.student.student_id, "BA-2026-AB12");
      assert.equal(created.student.email, "amina@example.com");
    }

    const dupId = store.create({
      name: "Second Student",
      studentId: "BA-2026-AB12",
      email: "second@example.com",
    });
    assert.equal(dupId.success, false);
    if (!dupId.success) assert.equal(dupId.error, "STUDENT_ID_IN_USE");

    const dupEmail = store.create({
      name: "Third Student",
      studentId: "BA-2026-CD34",
      email: "AMINA@example.com",
    });
    assert.equal(dupEmail.success, false);
    if (!dupEmail.success) assert.equal(dupEmail.error, "EMAIL_IN_USE");

    const invalidEmail = store.create({
      name: "Bad Email",
      studentId: "BA-2026-EF56",
      email: "not-an-email",
    });
    assert.equal(invalidEmail.success, false);
    if (!invalidEmail.success) assert.equal(invalidEmail.error, "INVALID_INPUT");

    assert.equal(StudentCreateSchema.safeParse({ name: "A", studentId: "X", email: "a@b.com" }).success, false);
  });

  it("records a history entry on edit, archives out of list and picker, restores back, and keeps archived student's certificate verifiable", async () => {
    const store = createInMemoryStudentWorkflow();
    const created = store.create({
      name: "Amina Hassan",
      studentId: "BA-2026-AB12",
      email: "amina@example.com",
      institution: "London",
    });
    assert.equal(created.success, true);
    if (!created.success) return;

    const edited = store.edit(
      {
        id: created.student.id,
        name: "Amina H. Hassan",
        studentId: "BA-2026-AB12",
        email: "amina@example.com",
        institution: "Manchester",
      },
      "2026-12-26T00:00:00.000Z"
    );
    assert.equal(edited.success, true);
    if (!edited.success) return;
    assert.equal(edited.student.edit_history.length, 1);
    assert.deepEqual(Object.keys(edited.student.edit_history[0].changes).sort(), ["institution", "name"]);
    assert.deepEqual(edited.student.edit_history[0].changes.institution, { from: "London", to: "Manchester" });

    // Archive removes student from active list and picker
    const archived = store.archive(created.student.id, "2026-12-26T01:00:00.000Z");
    assert.equal(archived.success, true);
    assert.equal(store.listActive().length, 0);
    assert.equal(store.listArchived().length, 1);
    assert.equal(store.searchPicker("Amina").length, 0);

    // An archived student's active certificate MUST still verify as Valid
    const verifyRes = await executePublicVerifyLookup("BA-CERT-9001", "certificate", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => {},
      findCertificate: async () => ({
        certificate_code: "BA-CERT-9001",
        holder_name: created.student.name,
        course_name: "Door Supervisor",
        holder_institution: created.student.institution,
        trainer_name: "Sarah Jenkins",
        hours: 24,
        result: "Pass",
        location: "Manchester",
        issued_at: "2026-01-15T10:00:00Z",
        revoked_at: null,
        revoked_reason: null,
        archived_at: null,
      }),
      findCard: async () => null,
      logLookup: async () => {},
    });
    assert.equal(verifyRes.outcome, "valid");

    // Restore brings student back into active list and picker
    const restored = store.restore(created.student.id);
    assert.equal(restored.success, true);
    assert.equal(store.listActive().length, 1);
    assert.equal(store.listArchived().length, 0);
    assert.equal(store.searchPicker("Amina").length, 1);
  });
});

describe("Public verification: outcomes, programme field, escalating lockout, admin exemption, and safe logs", () => {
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
    programme: "Door Supervisor",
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

  it("returns valid certificate and card results (with programme fallback) and never logs holder details", async () => {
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

    const cardWithProgramme = await executePublicVerifyLookup("ba-card-5678", "membership-card", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => { throw new Error("valid lookup must not update lockout"); },
      findCertificate: async () => null,
      findCard: async () => sampleCard,
      logLookup: async (entry) => { logs.push(entry); },
    });
    assert.equal(cardWithProgramme.outcome, "valid");
    if (cardWithProgramme.outcome === "valid" && cardWithProgramme.kind === "membership-card") {
      assert.equal(cardWithProgramme.programme, "Door Supervisor");
    }

    const legacyCard = await executePublicVerifyLookup("ba-card-5678", "membership-card", {
      isAdmin: async () => false,
      getLockout: async () => null,
      saveLockout: async () => {},
      findCertificate: async () => null,
      findCard: async () => ({ ...sampleCard, programme: null }),
      logLookup: async () => {},
    });
    assert.equal(legacyCard.outcome, "valid");
    if (legacyCard.outcome === "valid" && legacyCard.kind === "membership-card") {
      assert.equal(legacyCard.programme, "Membership Card");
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

  it("escalates lockout on wrong attempts only and exempts admins (single implementation in public-verify.ts)", () => {
    const t0 = Date.UTC(2026, 11, 26, 0, 0, 0);
    let rec = nextLockoutAfterWrongAttempt(null, t0);
    assert.equal(rec.wrong_count, 1);
    assert.equal(rec.blocked_until, null);

    rec = nextLockoutAfterWrongAttempt(rec, t0 + 1000);
    assert.equal(rec.wrong_count, 2);
    assert.equal(rec.blocked_until, null);

    rec = nextLockoutAfterWrongAttempt(rec, t0 + 2000);
    assert.equal(rec.wrong_count, VERIFICATION_SHORT_THRESHOLD);
    assert.equal(new Date(rec.blocked_until!).getTime(), t0 + 2000 + VERIFICATION_SHORT_BLOCK_MS);
    assert.equal(evaluateLockoutState(rec, t0 + 3000, false).blocked, true);
    assert.equal(evaluateLockoutState(rec, t0 + 3000, true).blocked, false);

    rec = nextLockoutAfterWrongAttempt(rec, t0 + 4000);
    rec = nextLockoutAfterWrongAttempt(rec, t0 + 5000);
    rec = nextLockoutAfterWrongAttempt(rec, t0 + 6000);
    assert.equal(rec.wrong_count, VERIFICATION_LONG_THRESHOLD);
    assert.equal(new Date(rec.blocked_until!).getTime(), t0 + 6000 + VERIFICATION_LONG_BLOCK_MS);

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
