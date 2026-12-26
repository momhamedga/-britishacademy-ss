import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CertificateIssueSchema,
  CourseLinkSchema,
  CredentialCodeUpdateSchema,
  CredentialCodeSelectionSchema,
  CredentialHolderAndCodeSchema,
  MembershipCardIssueSchema,
} from "../src/lib/credential-schemas.ts";
import {
  CredentialStudentSearchController,
  CREDENTIAL_STUDENT_SEARCH_TIMEOUT_MS,
  clearCredentialStudentSearch,
  isCertificateIssueDisabled,
  resolveCredentialStudentSearch,
  type CredentialStudentSearchScheduler,
  type CredentialStudentSearchState,
} from "../src/lib/credential-student-search.ts";
import StudentSearchResults from "../src/components/admin/StudentSearchResults.ts";
import type { StudentSearchActionButtonProps } from "../src/components/admin/StudentSearchResults.ts";
import {
  createCredentialPhotoRemoveHandler,
  handleFileDropRemove,
  hasFileDropValue,
  resetFileInputIfCleared,
} from "../src/lib/file-drop-control.ts";
import { createVerifiedCredential, executeCredentialVerification } from "../src/lib/credential-verification.ts";
import {
  classifyCredentialDbError,
  executeCredentialCodeChange,
  insertForCredentialHolder,
  insertWithOptionalUpload,
  issueCredentialWithCode,
  replaceStoredPhoto,
} from "../src/lib/credential-workflows.ts";
import {
  buildStudentCertificatesQuery,
  buildStudentMembershipCardQuery,
  buildStudentProfileQuery,
} from "../src/lib/student-queries.ts";

import {
  computeServerCourseProgress,
  executeUpdateLessonProgress,
  parseStoredCompletedLessons,
  type LessonRecord,
} from "../src/lib/progress.ts";
import { escapeHtml, getSafeRedirectPath, getSafeVideoEmbedUrl } from "../src/lib/security.ts";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  getRateLimitBucketCount,
  checkDatabaseRateLimit,
  peekDatabaseRateLimit,
  peekRateLimit,
  recordDatabaseRateLimitFailure,
  recordRateLimitFailure,
  resetRateLimitStore,
} from "../src/lib/rate-limit.ts";

describe("Fix 1: Server-side progress, duplicate titles, and updateLessonProgress gate", () => {
  const lessons: LessonRecord[] = [
    { id: "l-1", title: "Module 1: Intro" },
    { id: "l-2", title: "Module 2: Risk" },
    { id: "l-3", title: "Module 3: Response" },
  ];

  it("ignores fake/unknown lesson IDs and collapses duplicate tokens", () => {
    const res = computeServerCourseProgress(
      lessons,
      JSON.stringify(["l-1", "l-1", "fake-id", "Module 1: Intro"])
    );
    assert.equal(res.totalLessons, 3);
    assert.equal(res.completedCount, 1);
    assert.deepEqual(res.completedLessons, ["l-1"]);
    assert.equal(res.progress, 33);
    assert.equal("shouldIssueCertificate" in res, false);
  });

  it("validates membership card dates and accepts an optional accepted member photo", () => {
    const holder = {
      holderType: "new-person",
      holderName: "Taylor Example",
      codeMode: "generate",
      memberSince: "2025-01-01",
      validityEnd: null,
    };
    const photoFile = new File(["photo"], "member.png", { type: "image/png" });
    assert.equal(MembershipCardIssueSchema.safeParse({ ...holder, photoFile }).success, true);
    assert.equal(MembershipCardIssueSchema.safeParse({ ...holder, photoFile: new File(["photo"], "member.svg", { type: "image/svg+xml" }) }).success, false);
    assert.equal(MembershipCardIssueSchema.safeParse(holder).success, true);

    const adminUi = readFileSync(resolve("src/components/admin/CredentialAdmin.tsx"), "utf8");
    assert.ok(adminUi.includes("Existing student"));
    assert.ok(adminUi.includes("New person, no account"));
    assert.ok(adminUi.includes("memberSince"));
    assert.ok(adminUi.includes("photoFile"));
  });

  it("tracks duplicate lesson titles independently by lesson.id without auto-issuing certificates", () => {
    const duplicateTitleLessons: LessonRecord[] = [
      { id: "dup-1", title: "Practical Exercise" },
      { id: "dup-2", title: "Practical Exercise" },
    ];

    const step1 = computeServerCourseProgress(duplicateTitleLessons, "", {
      toggleLessonKey: "dup-1",
    });
    assert.deepEqual(step1.completedLessons, ["dup-1"]);
    assert.equal(step1.completedCount, 1);
    assert.equal(step1.progress, 50);

    const step2 = computeServerCourseProgress(
      duplicateTitleLessons,
      JSON.stringify(step1.completedLessons),
      { toggleLessonKey: "dup-2" }
    );
    assert.deepEqual(step2.completedLessons, ["dup-1", "dup-2"]);
    assert.equal(step2.completedCount, 2);
    assert.equal(step2.progress, 100);
    assert.equal("shouldIssueCertificate" in step2, false);
  });

  it("preserves a legacy single title containing a comma when it matches a known lesson", () => {
    const commaLessons: LessonRecord[] = [
      { id: "c-1", title: "Safety, Health & Environment" },
      { id: "c-2", title: "Fire Drills" },
    ];
    assert.deepEqual(
      parseStoredCompletedLessons("Safety, Health & Environment", commaLessons),
      ["Safety, Health & Environment"]
    );
    const res = computeServerCourseProgress(commaLessons, "Safety, Health & Environment");
    assert.deepEqual(res.completedLessons, ["c-1"]);
    assert.equal(res.completedCount, 1);
  });

  it("never reports certificate issuance when course has zero lessons", () => {
    const res = computeServerCourseProgress([], JSON.stringify(["l-1"]));
    assert.equal(res.totalLessons, 0);
    assert.equal(res.progress, 0);
    assert.equal("shouldIssueCertificate" in res, false);
  });

  it("executeUpdateLessonProgress rejects unauthenticated and unenrolled callers", async () => {
    let savedCount = 0;

    const unauth = await executeUpdateLessonProgress("course-1", { lessonKey: "l-1" }, {
      getStudentId: async () => null,
      getEnrollmentStatus: async () => ({ status: null }),
      getCourseLessons: async () => lessons,
      saveProgress: async () => { savedCount += 1; },
    });
    assert.deepEqual(unauth, { error: "UNAUTHORIZED" });

    const unenrolled = await executeUpdateLessonProgress("course-1", { lessonKey: "l-1" }, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => null,
      getCourseLessons: async () => lessons,
      saveProgress: async () => { savedCount += 1; },
    });
    assert.deepEqual(unenrolled, { error: "NOT_ENROLLED" });

    assert.equal(savedCount, 0);
  });

  it("executeUpdateLessonProgress collapses duplicates and ignores forged client counts", async () => {
    let currentStatus: string | null = JSON.stringify(["l-1", "l-1", "fake-lesson"]);
    let lastProgress = 0;

    const forgedPayload = {
      lessonKey: "l-2",
      totalLessons: 1,
      completedLessonsCount: 1,
    } as { lessonKey?: string; reset?: boolean };

    const res = await executeUpdateLessonProgress("course-1", forgedPayload, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => ({ status: currentStatus }),
      getCourseLessons: async () => lessons,
      saveProgress: async (_studentId, _courseId, progress, statusJson) => {
        lastProgress = progress;
        currentStatus = statusJson;
      },
    });

    assert.equal("success" in res && res.success, true);
    assert.equal(lastProgress, 67);
    assert.deepEqual(JSON.parse(currentStatus!), [
      { id: "l-1", title: "Module 1: Intro" },
      { id: "l-2", title: "Module 2: Risk" },
    ]);

    const finalRes = await executeUpdateLessonProgress("course-1", { lessonKey: "l-3" }, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => ({ status: currentStatus }),
      getCourseLessons: async () => lessons,
      saveProgress: async (_studentId, _courseId, progress, statusJson) => {
        lastProgress = progress;
        currentStatus = statusJson;
      },
    });
    assert.equal("success" in finalRes && finalRes.success, true);
    assert.equal(lastProgress, 100);
  });

  it("preserves student completions when a course edit replaces lesson IDs", async () => {
    const originalLessons: LessonRecord[] = [
      { id: "old-1", title: "Module 1: Intro" },
      { id: "old-2", title: "Module 2: Risk" },
    ];
    let storedStatus: string | null = null;

    await executeUpdateLessonProgress("course-1", { lessonKey: "old-1" }, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => ({ status: storedStatus }),
      getCourseLessons: async () => originalLessons,
      saveProgress: async (_s, _c, _p, statusJson) => { storedStatus = statusJson; },
    });
    assert.deepEqual(JSON.parse(storedStatus!), [{ id: "old-1", title: "Module 1: Intro" }]);

    const reInsertedLessons: LessonRecord[] = [
      { id: "new-1", title: "Module 1: Intro" },
      { id: "new-2", title: "Module 2: Risk" },
    ];

    const afterEdit = computeServerCourseProgress(reInsertedLessons, storedStatus);
    assert.deepEqual(afterEdit.completedLessons, ["new-1"]);
    assert.equal(afterEdit.progress, 50);

    const finalRes = await executeUpdateLessonProgress("course-1", { lessonKey: "new-2" }, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => ({ status: storedStatus }),
      getCourseLessons: async () => reInsertedLessons,
      saveProgress: async (_s, _c, _p, statusJson) => { storedStatus = statusJson; },
    });
    assert.equal("success" in finalRes && finalRes.success, true);
    assert.equal(finalRes.progress, 100);
    assert.deepEqual(JSON.parse(storedStatus!), [
      { id: "new-1", title: "Module 1: Intro" },
      { id: "new-2", title: "Module 2: Risk" },
    ]);
  });

  it("guards updateLessonProgress wiring to executeUpdateLessonProgress and transactional upsertCourse", () => {
    const academySrc = readFileSync(resolve("src/actions/academy-actions.ts"), "utf8");
    const fnStart = academySrc.indexOf("export async function updateLessonProgress(");
    assert.ok(fnStart > -1, "updateLessonProgress must exist");
    const fnBody = academySrc.slice(fnStart);
    assert.ok(
      fnBody.includes("return await executeUpdateLessonProgress(courseId, action,"),
      "updateLessonProgress must delegate directly to executeUpdateLessonProgress"
    );
    assert.ok(
      !academySrc.includes("INSERT INTO public.certificates"),
      "academy-actions.ts must never insert into public.certificates"
    );
    assert.ok(
      !academySrc.includes("issueCertificateIfMissing"),
      "academy-actions.ts must not auto-issue certificates"
    );
    const sigMatch = academySrc.match(/export async function updateLessonProgress\([\s\S]*?\)/);
    assert.ok(sigMatch);
    assert.ok(!sigMatch[0].includes("totalLessons"));
    assert.ok(!sigMatch[0].includes("completedLessonsCount"));
    assert.ok(!sigMatch[0].includes("completedLessonsTitles"));

    const adminSrc = readFileSync(resolve("src/actions/admin-actions.ts"), "utf8");
    assert.ok(adminSrc.includes("await sql.transaction(txQueries)"), "upsertCourse must use a single transaction for course and lessons");
    assert.ok(
      !adminSrc.includes("DELETE FROM public.lessons WHERE course_id::text = ${targetCourseId}"),
      "upsertCourse must not wipe all lessons on save"
    );
  });
});

describe("Fix 2: Unauthenticated password reset protection", () => {
  it("requestPasswordReset never updates students.access_code and uses rate limiting", () => {
    const src = readFileSync(resolve("src/actions/portal-auth.ts"), "utf8");
    const start = src.indexOf("export async function requestPasswordReset");
    const end = src.indexOf("export async function registerStudent");
    assert.ok(start > -1 && end > start, "requestPasswordReset body should exist");
    const body = src.slice(start, end);

    assert.ok(
      !body.includes("UPDATE students SET access_code"),
      "requestPasswordReset must never overwrite access_code"
    );
    assert.ok(body.includes("checkDatabaseRateLimit(`reset:ip:"), "must rate limit by IP in database");
    assert.ok(body.includes("checkDatabaseRateLimit(`reset:email:"), "must rate limit by email in database");
    assert.ok(body.includes("genericResponse"), "must return a generic response regardless of existence");
  });
});

describe("Fix 3: HTML escaping and video embed URL normalization", () => {
  it("returns only safe internal redirect paths", () => {
    assert.equal(getSafeRedirectPath("/dashboard"), "/dashboard");
    assert.equal(getSafeRedirectPath("//attacker.example"), "/");
    assert.equal(getSafeRedirectPath("/\\attacker.example"), "/");
    assert.equal(getSafeRedirectPath("/%5Cattacker.example"), "/");
    assert.equal(getSafeRedirectPath("/%5cattacker.example"), "/");
    assert.equal(getSafeRedirectPath("https://attacker.example"), "/");
    assert.equal(getSafeRedirectPath("/%2f%2fattacker.example"), "/");
    assert.equal(getSafeRedirectPath("javascript:alert(1)"), "/");
  });

  it("escapes HTML special characters in contact email fields", () => {
    const payload = `<script>alert("xss" & 'evil')</script>`;
    assert.equal(
      escapeHtml(payload),
      "&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;evil&#39;)&lt;/script&gt;"
    );
  });

  it("normalizes all accepted YouTube, Vimeo, and legacy iframe formats (keeping Vimeo ?h=)", () => {
    assert.equal(
      getSafeVideoEmbedUrl("https://youtu.be/dQw4w9WgXcQ"),
      "https://www.youtube.com/embed/dQw4w9WgXcQ"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      "https://www.youtube.com/embed/dQw4w9WgXcQ"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ"),
      "https://www.youtube.com/embed/dQw4w9WgXcQ"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1"),
      "https://www.youtube.com/embed/dQw4w9WgXcQ"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://youtube-nocookie.com/embed/dQw4w9WgXcQ"),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://player.vimeo.com/video/123456789"),
      "https://player.vimeo.com/video/123456789"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://player.vimeo.com/video/123456789?h=abcdef1234&title=0"),
      "https://player.vimeo.com/video/123456789?h=abcdef1234"
    );
    assert.equal(
      getSafeVideoEmbedUrl("https://vimeo.com/123456789"),
      "https://player.vimeo.com/video/123456789"
    );
    assert.equal(
      getSafeVideoEmbedUrl(
        '<iframe src="https://player.vimeo.com/video/123456789?h=abcdef1234&amp;badge=0" allowfullscreen></iframe>'
      ),
      "https://player.vimeo.com/video/123456789?h=abcdef1234"
    );
    assert.equal(
      getSafeVideoEmbedUrl('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>'),
      "https://www.youtube.com/embed/dQw4w9WgXcQ"
    );
  });

  it("rejects untrusted hosts, javascript:, http:, and malformed iframe snippets", () => {
    assert.equal(getSafeVideoEmbedUrl("javascript:alert(1)"), null);
    assert.equal(getSafeVideoEmbedUrl("http://www.youtube.com/embed/dQw4w9WgXcQ"), null);
    assert.equal(getSafeVideoEmbedUrl("https://evil.com/embed/dQw4w9WgXcQ"), null);
    assert.equal(getSafeVideoEmbedUrl("https://youtube.com.evil.com/embed/dQw4w9WgXcQ"), null);
    assert.equal(getSafeVideoEmbedUrl('<iframe src="https://evil.com/embed/123"></iframe>'), null);
    assert.equal(getSafeVideoEmbedUrl("<script>alert(1)</script>"), null);
  });

  it("extracts the FIRST src attribute when an iframe snippet carries two", () => {
    assert.equal(
      getSafeVideoEmbedUrl(
        '<iframe src="https://www.youtube.com/embed/firstVideo1" data-x="1" src="https://www.youtube.com/embed/secondVid2"></iframe>'
      ),
      "https://www.youtube.com/embed/firstVideo1"
    );
    assert.equal(
      getSafeVideoEmbedUrl(
        '<iframe src="https://evil.com/bad" src="https://www.youtube.com/embed/secondVid2"></iframe>'
      ),
      null
    );
  });

  it("ignores data-src so a hostile data-src cannot shadow the real src attribute", () => {
    assert.equal(
      getSafeVideoEmbedUrl(
        '<iframe data-src="https://evil.com/embed/bad123" src="https://www.youtube.com/embed/goodVideo1"></iframe>'
      ),
      "https://www.youtube.com/embed/goodVideo1"
    );
    assert.equal(
      getSafeVideoEmbedUrl('<iframe data-src="https://www.youtube.com/embed/goodVideo1"></iframe>'),
      null
    );
  });

  it("StudyDashboardClient no longer uses dangerouslySetInnerHTML", () => {
    const src = readFileSync(resolve("src/components/StudyDashboardClient.tsx"), "utf8");
    assert.ok(!src.includes("dangerouslySetInnerHTML"));
  });

  it("contact.ts escapes user_name, user_email, subject, and message", () => {
    const src = readFileSync(resolve("src/actions/contact.ts"), "utf8");
    assert.ok(src.includes("escapeHtml(user_name)"));
    assert.ok(src.includes("escapeHtml(user_email)"));
    assert.ok(src.includes("escapeHtml(subject)"));
    assert.ok(src.includes("escapeHtml(message)"));
  });
});

describe("Fix 4: Rate limiting, spoof-resistant IP extraction, and secure cookie guard", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("counts failures only via peekRateLimit + recordRateLimitFailure", () => {
    const windowMs = 60_000;
    const t0 = 1_000_000;

    // Repeated successful peeks never block.
    for (let i = 0; i < 10; i++) {
      assert.equal(peekRateLimit("admin-login:ip:1.2.3.4", 3, windowMs, t0).allowed, true);
    }

    // 3 failures reach the limit and block subsequent attempts.
    assert.equal(recordRateLimitFailure("admin-login:ip:1.2.3.4", 3, windowMs, t0).allowed, true);
    assert.equal(recordRateLimitFailure("admin-login:ip:1.2.3.4", 3, windowMs, t0).allowed, true);
    assert.equal(recordRateLimitFailure("admin-login:ip:1.2.3.4", 3, windowMs, t0).allowed, false);
    assert.equal(peekRateLimit("admin-login:ip:1.2.3.4", 3, windowMs, t0 + 5).allowed, false);

    // Window expiry unblocks.
    assert.equal(peekRateLimit("admin-login:ip:1.2.3.4", 3, windowMs, t0 + windowMs + 1).allowed, true);
  });

  it("caps the bucket map size even when flooded with unique non-expired keys", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 50; i++) {
      checkRateLimit(`flood:${i}`, 5, 60_000, t0, 10);
    }
    assert.ok(getRateLimitBucketCount() <= 10);
  });

  it("falls back to the in-memory limiter and blocks repeated attempts when the database fails", async () => {
    const databaseFailure = async () => {
      throw new Error("database unavailable");
    };
    const first = await checkDatabaseRateLimit("db-failure:test", 2, 60_000, databaseFailure);
    const second = await checkDatabaseRateLimit("db-failure:test", 2, 60_000, databaseFailure);
    const third = await checkDatabaseRateLimit("db-failure:test", 2, 60_000, databaseFailure);
    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(third.allowed, false);
  });

  it("blocks repeated login and admin-login attempts when database peek and record fail", async () => {
    const databaseFailure = async () => {
      throw new Error("database unavailable");
    };
    for (const key of ["login:ip:test", "login:id:test", "admin-login:ip:test"]) {
      resetRateLimitStore();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        assert.equal((await peekDatabaseRateLimit(key, 3, 60_000, databaseFailure)).allowed, true);
        await recordDatabaseRateLimitFailure(key, 3, 60_000, databaseFailure);
      }
      assert.equal((await peekDatabaseRateLimit(key, 3, 60_000, databaseFailure)).allowed, false);
    }
  });

  it("returns an explicit rate-limited result for repeated credential verification attempts", async () => {
    const response = await executeCredentialVerification("BA-CERT-OLD-CODE", {
      peekLimit: async () => ({ allowed: false, retryAfterSeconds: 42 }),
      recordFailure: async () => assert.fail("A rate-limited request must not record a failure"),
      findCertificate: async () => {
        assert.fail("A limited request must not query certificate records");
      },
      findMembershipCard: async () => {
        assert.fail("A limited request must not query membership-card records");
      },
    });
    assert.deepEqual(response, {
      success: false,
      kind: "rate-limited",
      message: "Too many attempts. Please try again in 42 seconds.",
    });
  });

  it("does not consume verification attempts for successful credential checks", async () => {
    let recordedFailures = 0;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const result = await executeCredentialVerification("BA-CERT-VALID", {
        peekLimit: async () => ({ allowed: recordedFailures < 10, retryAfterSeconds: 60 }),
        recordFailure: async () => {
          recordedFailures += 1;
        },
        findCertificate: async () => ({
          certificate_code: "BA-CERT-VALID",
          issued_at: "2026-12-24T20:00:00Z",
          revoked_at: null,
          course_name: "Safety Leadership",
          holder_name: "Student",
        }),
        findMembershipCard: async () => null,
      });
      assert.equal(result.success, true);
    }
    assert.equal(recordedFailures, 0);
  });

  it("uses only the first x-forwarded-for hop and ignores spoofed x-real-ip headers", () => {
    const headers1 = new Headers({
      "x-real-ip": "192.0.2.55",
      "x-forwarded-for": "198.51.100.1, 203.0.113.9",
    });
    const headers2 = new Headers({
      "x-real-ip": "192.0.2.99",
      "x-forwarded-for": "198.51.100.1, 203.0.113.42",
    });
    assert.equal(getClientIpFromHeaders(headers1), "198.51.100.1");
    assert.equal(getClientIpFromHeaders(headers2), "198.51.100.1");
    assert.equal(getClientIpFromHeaders(new Headers({ "x-real-ip": "192.0.2.55" })), "unknown");
  });

  it("keeps student and credential blobs private and signs short-lived URLs", async () => {
    const credentialActionsSrc = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    const studentActionsSrc = readFileSync(resolve("src/actions/student-actions.ts"), "utf8");
    assert.ok(!credentialActionsSrc.includes('access: "public"'));
    assert.ok(!studentActionsSrc.includes('access: "public"'));
    assert.ok(credentialActionsSrc.includes('access: "private"'));
    assert.ok(studentActionsSrc.includes('access: "private"'));
    assert.ok(credentialActionsSrc.includes("certificate_url = NULL"));
    assert.ok(credentialActionsSrc.includes("photo_url = NULL"));

    const prevSecret = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "short";
    try {
      const {
        createSignedBlobToken,
        verifySignedBlobToken,
        isAllowedVercelBlobUrl,
        buildSignedBlobUrl,
        getPrivateBlobToken,
        getPublicBlobToken,
      } = await import("../src/lib/private-blob.ts");
      const validUrl = "https://abc123.private.blob.vercel-storage.com/certificates/test.pdf";
      assert.equal(isAllowedVercelBlobUrl(validUrl), true);
      assert.equal(isAllowedVercelBlobUrl("https://evil.example.com/file.pdf"), false);
      const token = createSignedBlobToken(validUrl, 60);
      assert.deepEqual(verifySignedBlobToken(token), { url: validUrl });
      assert.ok(buildSignedBlobUrl(validUrl)?.startsWith("/api/credentials/file?token="));
      assert.equal(verifySignedBlobToken(`${token}x`), null);
      assert.equal(verifySignedBlobToken(token, Math.floor(Date.now() / 1000) + 120), null);

      delete process.env.SESSION_SECRET;
      assert.throws(() => buildSignedBlobUrl(validUrl), /SESSION_SECRET/);

      const prevPriv = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
      const prevPub = process.env.BLOB_READ_WRITE_TOKEN;
      delete process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
      delete process.env.BLOB_READ_WRITE_TOKEN;
      try {
        assert.throws(() => getPrivateBlobToken(), /private blob store not configured/);
        assert.throws(() => getPublicBlobToken(), /public blob store not configured/);
      } finally {
        if (prevPriv !== undefined) process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = prevPriv;
        if (prevPub !== undefined) process.env.BLOB_READ_WRITE_TOKEN = prevPub;
      }
    } finally {
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
    }
  });

  it("closes public registration route, login link, and server action", () => {
    assert.equal(existsSync(resolve("src/app/(public)/register/page.tsx")), false);
    const loginSrc = readFileSync(resolve("src/app/(public)/login/page.tsx"), "utf8");
    assert.ok(!loginSrc.includes('href="/register"'));
    const authSrc = readFileSync(resolve("src/actions/portal-auth.ts"), "utf8");
    const regStart = authSrc.indexOf("export async function registerStudent(");
    assert.ok(regStart > -1);
    const regBody = authSrc.slice(regStart, regStart + 300);
    assert.ok(regBody.includes("Public registration is closed"));
    assert.ok(!regBody.includes("INSERT INTO students"));
  });

  it("admin login has no constant global bucket and cookies stay Secure in production", () => {
    const authSrc = readFileSync(resolve("src/actions/portal-auth.ts"), "utf8");
    assert.ok(!authSrc.includes("admin-login:id:admin-uplink"));
    assert.ok(authSrc.includes("peekDatabaseRateLimit(`admin-login:ip:"));
    assert.ok(authSrc.includes("recordDatabaseRateLimitFailure(`admin-login:ip:"));
    assert.ok(authSrc.includes("peekDatabaseRateLimit(`login:ip:"));
    assert.ok(authSrc.includes("recordDatabaseRateLimitFailure(`login:id:"));
    assert.ok(authSrc.includes("if (process.env.NODE_ENV === 'production') return true;"));
  });

  it("routes all admin and student credential files through /api/credentials/file and guards shared blob deletion", async () => {
    const { toAdminCredentialFileUrl } = await import("../src/lib/credential-file-url.ts");
    const blobUrl = "https://abc123.private.blob.vercel-storage.com/certificates/sample.pdf";
    assert.equal(
      toAdminCredentialFileUrl(blobUrl),
      `/api/credentials/file?url=${encodeURIComponent(blobUrl)}`
    );
    assert.equal(toAdminCredentialFileUrl("/logo.webp"), "/logo.webp");

    const credActions = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    const stuActions = readFileSync(resolve("src/actions/student-actions.ts"), "utf8");
    const adminActions = readFileSync(resolve("src/actions/admin-actions.ts"), "utf8");
    assert.ok(credActions.includes("SELECT 1 FROM public.courses WHERE certificate_template_url = "));
    assert.ok(stuActions.includes("SELECT 1 FROM public.courses WHERE certificate_template_url = "));
    assert.ok(adminActions.includes("access: 'private'"));

    const credAdmin = readFileSync(resolve("src/components/admin/CredentialAdmin.tsx"), "utf8");
    const stuAdmin = readFileSync(resolve("src/components/admin/StudentsAdmin.tsx"), "utf8");
    const certsAction = readFileSync(resolve("src/actions/certificates.ts"), "utf8");
    const memberPage = readFileSync(resolve("src/app/(portal)/dashboard/MembershipCard/page.tsx"), "utf8");
    assert.ok(credAdmin.includes("toAdminCredentialFileUrl("));
    assert.ok(stuAdmin.includes("toAdminCredentialFileUrl("));
    assert.ok(certsAction.includes("buildSignedBlobUrl("));
    assert.ok(memberPage.includes("buildSignedBlobUrl("));

    const studyUi = readFileSync(resolve("src/components/StudyDashboardClient.tsx"), "utf8");
    const certsUi = readFileSync(resolve("src/components/portal/CertificatesList.tsx"), "utf8");
    assert.ok(!studyUi.includes("unlocked and ready for deployment"));
    assert.ok(!studyUi.includes("Get Certificate"));
    assert.ok(!certsUi.includes("automatic certification deployment"));

    const enrollUi = readFileSync(resolve("src/components/portal/EnrollButton.tsx"), "utf8");
    const deniedUi = readFileSync(resolve("src/components/course/AccessDeniedModal.tsx"), "utf8");
    assert.ok(!enrollUi.includes("/register"));
    assert.ok(!deniedUi.includes("/register"));
  });
});

describe("Credentials: course links, revocation, and student ownership", () => {
  class SearchClock implements CredentialStudentSearchScheduler {
    private nextId = 0;
    private now = 0;
    private timers = new Map<number, { at: number; callback: () => void }>();

    setTimeout(callback: () => void, delayMs: number): number {
      const id = ++this.nextId;
      this.timers.set(id, { at: this.now + delayMs, callback });
      return id;
    }

    clearTimeout(id: number): void {
      this.timers.delete(id);
    }

    advanceBy(milliseconds: number): void {
      this.now += milliseconds;
      while (true) {
        const due = [...this.timers.entries()]
          .filter(([, timer]) => timer.at <= this.now)
          .sort((left, right) => left[1].at - right[1].at)[0];
        if (!due) return;
        this.timers.delete(due[0]);
        due[1].callback();
      }
    }
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((resolvePromise) => {
      resolve = resolvePromise;
    });
    return { promise, resolve };
  }

  async function flushMicrotasks() {
    for (let index = 0; index < 5; index += 1) await Promise.resolve();
  }

  const TestActionButton = ({
    children,
    type = "button",
    onClick,
    disabled,
    className,
    variant,
    size,
    "aria-pressed": ariaPressed,
  }: StudentSearchActionButtonProps) => createElement(
    "button",
    {
      type,
      onClick,
      disabled,
      className,
      "aria-pressed": ariaPressed,
      "data-variant": variant,
      "data-size": size,
    },
    children
  );

  const searchResultsProps = (
    state: CredentialStudentSearchState,
    onSelect = () => {},
    onChangeSelection = () => {},
    onClear = () => {},
    onRetry = () => {}
  ) => ({
    ...state,
    onSelect,
    onChangeSelection,
    onClear,
    onRetry,
    ButtonComponent: TestActionButton,
  });

  it("renders every student search match with name, student ID, and email", () => {
    const students = [
      { id: "student-1", student_id: "BA-1001", name: "Avery Example", email: "avery@example.com" },
      { id: "student-2", student_id: "BA-1002", name: "Jordan Example", email: "jordan@example.com" },
    ];
    const markup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps({ ...clearCredentialStudentSearch(), students, highlightedIndex: 0 }),
    }));
    assert.match(markup, /aria-label="Student search matches"/);
    assert.doesNotMatch(markup, /aria-label="Selected student"/);
    for (const value of ["Avery Example", "BA-1001", "avery@example.com", "Jordan Example", "BA-1002", "jordan@example.com"]) {
      assert.ok(markup.includes(value), `Rendered matches must include ${value}`);
    }
    assert.equal((markup.match(/<li/g) ?? []).length, 2);
    assert.equal((markup.match(/Use this student/g) ?? []).length, 2);
    assert.match(markup, /Keyboard highlighted — press Enter to select/);
    assert.match(markup, /data-variant="primary"/);
  });

  it("auto-selects one result and renders only the confirmed holder", () => {
    const match = { id: "student-1", student_id: "BA-1001", name: "Avery Example", email: "avery@example.com" };
    const search = resolveCredentialStudentSearch("Avery", [match]);
    const markup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(search),
    }));
    assert.equal(search.selectedStudentId, match.id);
    assert.equal(search.selectedStudent, match);
    assert.match(markup, /aria-label="Selected student"/);
    assert.match(markup, /Avery Example/);
    assert.match(markup, /BA-1001/);
    assert.match(markup, /avery@example\.com/);
    assert.match(markup, />Selected student</);
    assert.doesNotMatch(markup, /aria-label="Student search matches"/);
    assert.doesNotMatch(markup, /Use this student/);
    assert.match(markup, />Clear</);
    assert.match(markup, />Change</);
    assert.doesNotMatch(markup, /aria-pressed/);
  });

  it("renders the no-match message for an empty search result", () => {
    const search = resolveCredentialStudentSearch("nobody", []);
    const markup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(search),
    }));
    assert.match(markup, /role="status"/);
    assert.match(markup, /No student matches &quot;nobody&quot;/);
  });

  it("starts searching after typing with a 250ms debounce and ignores stale responses", async () => {
    const clock = new SearchClock();
    const calls: string[] = [];
    const responses = new Map<string, ReturnType<typeof deferred<{
      id: string;
      student_id: string;
      name: string;
      email: string;
    }[]>>>();
    let state = clearCredentialStudentSearch();
    const controller = new CredentialStudentSearchController(
      (query) => {
        calls.push(query);
        const pending = deferred<typeof state.students>();
        responses.set(query, pending);
        return pending.promise;
      },
      (next) => { state = next; },
      () => {},
      clock
    );

    controller.update("a");
    clock.advanceBy(250);
    assert.deepEqual(calls, [], "queries shorter than two characters must not search");

    controller.update("  Al ");
    clock.advanceBy(249);
    assert.deepEqual(calls, []);
    clock.advanceBy(1);
    assert.deepEqual(calls, ["Al"], "typing starts a search without a button click");
    assert.equal(state.isSearching, true);

    controller.update("Alice");
    clock.advanceBy(250);
    assert.deepEqual(calls, ["Al", "Alice"]);
    const latest = { id: "student-2", student_id: "BA-2", name: "Alice New", email: "alice@new.test" };
    responses.get("Alice")?.resolve([latest]);
    await flushMicrotasks();
    assert.equal(state.selectedStudentId, "student-2");

    const stale = { id: "student-1", student_id: "BA-1", name: "Al Earlier", email: "al@old.test" };
    responses.get("Al")?.resolve([stale]);
    await flushMicrotasks();
    assert.deepEqual(state.students, [latest], "a late earlier response cannot replace newer matches");
    assert.equal(state.selectedStudentId, "student-2");
    controller.dispose();
  });

  it("selection swaps the list for confirmation; Change restores it and Clear empties everything", async () => {
    const clock = new SearchClock();
    let state = clearCredentialStudentSearch();
    let selectedStudentId = "";
    const controller = new CredentialStudentSearchController(
      async () => [
        { id: "student-1", student_id: "BA-1", name: "Avery One", email: "avery@one.test" },
        { id: "student-2", student_id: "BA-2", name: "Avery Two", email: "avery@two.test" },
      ],
      (next) => { state = next; },
      (studentId) => { selectedStudentId = studentId; },
      clock
    );

    controller.update("Avery");
    clock.advanceBy(250);
    await flushMicrotasks();
    assert.equal(state.query, "Avery");
    const listMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.match(listMarkup, /aria-label="Student search matches"/);
    assert.doesNotMatch(listMarkup, /aria-label="Selected student"/);
    assert.equal((listMarkup.match(/Use this student/g) ?? []).length, 2);

    controller.select("student-2");
    assert.equal(selectedStudentId, "student-2");
    assert.equal(state.selectedStudent?.name, "Avery Two");
    const selectedMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.match(selectedMarkup, /aria-label="Selected student"/);
    assert.match(selectedMarkup, /Avery Two/);
    assert.match(selectedMarkup, />Clear</);
    assert.match(selectedMarkup, />Change</);
    assert.doesNotMatch(selectedMarkup, /aria-label="Student search matches"/);
    assert.doesNotMatch(selectedMarkup, /Use this student/);

    controller.changeSelection();
    assert.equal(selectedStudentId, "");
    assert.equal(state.selectedStudent, null);
    assert.equal(state.query, "Avery", "Change preserves the current query");
    const changedMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.match(changedMarkup, /aria-label="Student search matches"/);
    assert.doesNotMatch(changedMarkup, /aria-label="Selected student"/);
    assert.equal((changedMarkup.match(/Use this student/g) ?? []).length, 2);

    controller.clear();
    assert.equal(state.query, "");
    assert.equal(selectedStudentId, "");
    assert.deepEqual(state.students, []);
    assert.equal(state.selectedStudent, null);
    const clearedMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.equal(clearedMarkup, "");
    const issueDisabled = isCertificateIssueDisabled({
      pending: false,
      holderType: "existing-student",
      studentId: selectedStudentId,
      holderName: "",
      linkType: "course",
      courseId: "course-1",
      courseName: "",
      codeMode: "generate",
      customCode: "",
    });
    assert.equal(issueDisabled, true);
    controller.dispose();
  });

  it("aborts a timed-out search, shows retry, and retries the same query", async () => {
    const clock = new SearchClock();
    let state = clearCredentialStudentSearch();
    const signals: AbortSignal[] = [];
    let calls = 0;
    const controller = new CredentialStudentSearchController(
      (_query, signal) => {
        calls += 1;
        signals.push(signal);
        return new Promise(() => {});
      },
      (next) => { state = next; },
      () => {},
      clock
    );

    controller.update("Avery");
    clock.advanceBy(250);
    assert.equal(state.isSearching, true);
    clock.advanceBy(CREDENTIAL_STUDENT_SEARCH_TIMEOUT_MS);
    await flushMicrotasks();
    assert.equal(signals[0].aborted, true);
    assert.equal(state.isSearching, false);
    assert.equal(state.query, "Avery");
    assert.equal(state.error, "Students could not be searched. Please try again.");
    const errorMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state, () => {}, () => {}, () => {}, () => controller.retry()),
    }));
    assert.match(errorMarkup, /role="alert"/);
    assert.match(errorMarkup, />Retry search</);

    controller.retry();
    assert.equal(state.query, "Avery");
    assert.equal(state.error, "");
    clock.advanceBy(250);
    assert.equal(calls, 2);
    assert.equal(state.isSearching, true);
    controller.dispose();
    assert.equal(signals[1].aborted, true);
  });

  it("moves through result matches and selects the highlighted student", async () => {
    const clock = new SearchClock();
    let state = clearCredentialStudentSearch();
    let selectedStudentId = "";
    const controller = new CredentialStudentSearchController(
      async () => [
        { id: "student-1", student_id: "BA-1", name: "Avery One", email: "avery@one.test" },
        { id: "student-2", student_id: "BA-2", name: "Avery Two", email: "avery@two.test" },
      ],
      (next) => { state = next; },
      (studentId) => { selectedStudentId = studentId; },
      clock
    );

    controller.update("Avery");
    clock.advanceBy(250);
    await flushMicrotasks();
    controller.moveHighlight(1);
    const highlightedMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.match(highlightedMarkup, /Keyboard highlighted — press Enter to select/);
    assert.doesNotMatch(highlightedMarkup, /aria-label="Selected student"/);
    controller.moveHighlight(1);
    assert.equal(state.highlightedIndex, 1);
    controller.selectHighlighted();
    assert.equal(selectedStudentId, "student-2");
    assert.equal(state.selectedStudent?.name, "Avery Two");
    const selectedMarkup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.match(selectedMarkup, /aria-label="Selected student"/);
    assert.doesNotMatch(selectedMarkup, /Keyboard highlighted/);
    controller.dispose();
  });

  it("shows Searching while the live request is in flight", () => {
    const clock = new SearchClock();
    let state = clearCredentialStudentSearch();
    const pending = deferred<typeof state.students>();
    const controller = new CredentialStudentSearchController(
      () => pending.promise,
      (next) => { state = next; },
      () => {},
      clock
    );
    controller.update("Avery");
    clock.advanceBy(250);
    const markup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps(state),
    }));
    assert.equal(state.isSearching, true);
    assert.match(markup, /Searching…/);
    controller.dispose();
  });

  it("never renders the match list alongside a selected student even when selectedStudent is null", () => {
    const students = [
      { id: "student-1", student_id: "BA-1001", name: "Avery Example", email: "avery@example.com" },
      { id: "student-2", student_id: "BA-1002", name: "Jordan Example", email: "jordan@example.com" },
    ];
    const markup = renderToStaticMarkup(createElement(StudentSearchResults, {
      ...searchResultsProps({
        ...clearCredentialStudentSearch(),
        students,
        selectedStudentId: "student-1",
        selectedStudent: null,
      }),
    }));
    assert.match(markup, /aria-label="Selected student"/);
    assert.match(markup, /Avery Example/);
    assert.doesNotMatch(markup, /Jordan Example/);
    assert.doesNotMatch(markup, /Use this student/);
  });

  it("keeps credential revoke state per row and refreshes after successful actions", () => {
    const source = readFileSync(resolve("src/components/admin/CredentialAdmin.tsx"), "utf8");
    assert.match(source, /activeCertificates\.map\(\(certificate\) => \([\s\S]*?<CertificateRow[\s\S]*?certificate=\{certificate\}/);
    assert.match(source, /activeCards\.map\(\(card\) => \([\s\S]*?<MembershipCardRow[\s\S]*?card=\{card\}/);
    assert.match(source, /function CertificateRow[\s\S]*?const \[isRevoking, setIsRevoking\] = useState\(false\)/);
    assert.match(source, /function MembershipCardRow[\s\S]*?const \[isRevoking, setIsRevoking\] = useState\(false\)/);
    assert.match(source, /const result = await revokeCertificate\(\{[\s\S]*?certificateId: certificate\.id,[\s\S]*?reason:/);
    assert.match(source, /const result = await revokeMembershipCard\(\{[\s\S]*?cardId: card\.id,[\s\S]*?reason:/);
    assert.match(source, /<ConfirmDialog/);
  });

  it("validates revoke IDs as bounded strings rather than UUIDs", () => {
    const source = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    assert.match(source, /CertificateIdSchema = z\.object\(\{\s*certificateId: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(64\)/);
    assert.match(source, /CardIdSchema = z\.object\(\{\s*cardId: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(64\)/);
    assert.doesNotMatch(source, /(?:CertificateIdSchema|CardIdSchema)[\s\S]{0,120}z\.string\(\)\.uuid\(\)/);
  });

  it("reports zero-row revocations as NOT_FOUND before revalidating", () => {
    const source = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    for (const actionName of ["revokeCertificate", "revokeMembershipCard"]) {
      const action = source.slice(source.indexOf(`export async function ${actionName}`));
      assert.match(action, /const rows = await sql`[\s\S]*?RETURNING id::text AS id[\s\S]*?`;/);
      assert.match(action, /if \(rows\.length === 0\) return \{ success: false, error: "NOT_FOUND" \};[\s\S]*?revalidatePath/);
    }
  });

  it("shows plain revoke failure sentences instead of action error codes", () => {
    const source = readFileSync(resolve("src/components/admin/CredentialAdmin.tsx"), "utf8");
    assert.match(source, /function revokeErrorMessage\(error: string \| undefined\)[\s\S]*case "INVALID_INPUT":[\s\S]*case "UNAUTHORIZED":[\s\S]*case "NOT_FOUND":/);
    assert.match(source, /setError\(revokeErrorMessage\(result\.error\)\)/);
    assert.doesNotMatch(source, /setError\(result\.error \?\? "CERTIFICATE_REVOKE_FAILED"\)/);
    assert.doesNotMatch(source, /setError\(result\.error \?\? "MEMBERSHIP_CARD_REVOKE_FAILED"\)/);
  });

  it("allows an empty verification submit to show an input message", () => {
    const source = readFileSync(resolve("src/components/certifications/CertificateVerification.tsx"), "utf8");
    assert.ok(source.includes("if (!code.trim())"));
    assert.ok(source.includes("setStatus('empty-input')"));
    assert.ok(source.includes("Enter a certificate or membership number first."));
    assert.ok(source.includes("disabled={status === 'loading'}"));
  });

  it("accepts all three certificate course-linking paths", () => {
    assert.equal(CourseLinkSchema.safeParse({ linkType: "course", courseId: "11111111-1111-4111-8111-111111111111" }).success, true);
    assert.equal(CourseLinkSchema.safeParse({ linkType: "name", courseName: "Safety Leadership" }).success, true);
    assert.equal(CourseLinkSchema.safeParse({ linkType: "none" }).success, true);
  });

  it("validates optional certificate uploads by type and size", () => {
    const holder = {
      holderType: "new-person",
      holderName: "Taylor Example",
      courseLink: { linkType: "none" },
      codeMode: "generate",
    } as const;
    assert.equal(CertificateIssueSchema.safeParse({
      ...holder,
      certificateFile: new File(["pdf"], "certificate.pdf", { type: "application/pdf" }),
    }).success, true);
    assert.equal(CertificateIssueSchema.safeParse({
      ...holder,
      certificateFile: new File(["text"], "certificate.txt", { type: "text/plain" }),
    }).success, false);
    assert.equal(CertificateIssueSchema.safeParse(holder).success, true);
  });

  it("inserts student and standalone holders and rejects both or neither", async () => {
    const inserted: Array<{ studentId: string | null; holderName: string | null }> = [];
    const insert = async (holder: { studentId: string | null; holderName: string | null }) => {
      inserted.push(holder);
      return holder;
    };
    assert.deepEqual(await insertForCredentialHolder({
      holderType: "existing-student",
      studentId: "  student-1  ",
    }, insert), { studentId: "student-1", holderName: null });
    assert.deepEqual(await insertForCredentialHolder({
      holderType: "new-person",
      holderName: "  Taylor Example  ",
    }, insert), { studentId: null, holderName: "Taylor Example" });
    await assert.rejects(insertForCredentialHolder({
      holderType: "new-person",
      studentId: "student-1",
      holderName: "Taylor Example",
    }, insert), /exactly one holder/);
    await assert.rejects(insertForCredentialHolder({
      holderType: "existing-student",
    }, insert), /exactly one holder/);
    assert.equal(inserted.length, 2);

    const migration = readFileSync(resolve("migrations/002_standalone_credential_holders.sql"), "utf8");
    assert.ok(migration.includes("certificates_holder_identity_check"));
    assert.ok(migration.includes("membership_cards_holder_identity_check"));
  });

  it("issues generated and typed codes and rejects a duplicate typed code", async () => {
    assert.equal(CredentialCodeSelectionSchema.safeParse({ codeMode: "generate" }).success, true);
    const customCode = CredentialCodeSelectionSchema.safeParse({ codeMode: "custom", customCode: "  BAA-2026-01  " });
    assert.equal(customCode.success, true);
    if (customCode.success) assert.equal(customCode.data.customCode, "BAA-2026-01");
    assert.equal(CredentialCodeSelectionSchema.safeParse({ codeMode: "custom", customCode: "A".repeat(65) }).success, false);
    assert.equal(CertificateIssueSchema.safeParse({
      holderType: "existing-student",
      studentId: "11111111-1111-4111-8111-111111111111",
      courseLink: { linkType: "none" },
      codeMode: "generate",
    }).success, true);
    assert.equal(CertificateIssueSchema.safeParse({
      holderType: "new-person",
      holderName: "Taylor Example",
      courseLink: { linkType: "none" },
      codeMode: "custom",
      customCode: "BAA-2026-01",
    }).success, true);
    assert.equal(CredentialHolderAndCodeSchema.safeParse({
      holderType: "existing-student",
      studentId: "11111111-1111-4111-8111-111111111111",
      codeMode: "generate",
      customCode: "CLIENT-CODE",
    }).success, false);

    const insertedCodes: string[] = [];
    const typed = await issueCredentialWithCode({
      customCode: "BAA-2026-01",
      generateCode: () => "GENERATED",
      codeExists: async () => false,
      insert: async (code) => {
        insertedCodes.push(code);
        return { code };
      },
    });
    assert.deepEqual(typed, {
      success: true,
      code: "BAA-2026-01",
      record: { code: "BAA-2026-01" },
    });

    const generated = await issueCredentialWithCode({
      customCode: null,
      generateCode: () => "BA-CERT-GENERATED",
      codeExists: async () => false,
      insert: async (code) => {
        insertedCodes.push(code);
        return { code };
      },
    });
    assert.deepEqual(generated, {
      success: true,
      code: "BA-CERT-GENERATED",
      record: { code: "BA-CERT-GENERATED" },
    });

    let duplicateInsertCalled = false;
    const duplicate = await issueCredentialWithCode({
      customCode: "BAA-2026-01",
      generateCode: () => "UNUSED",
      codeExists: async () => true,
      insert: async () => {
        duplicateInsertCalled = true;
        return { code: "BAA-2026-01" };
      },
    });
    assert.deepEqual(duplicate, { success: false, error: "CODE_ALREADY_IN_USE" });
    assert.equal(duplicateInsertCalled, false);
    assert.deepEqual(insertedCodes, ["BAA-2026-01", "BA-CERT-GENERATED"]);
  });

  it("refuses credential code changes before lookup or update when caller is not admin", async () => {
    let codeLookups = 0;
    let updates = 0;
    const result = await executeCredentialCodeChange({
      kind: "certificate",
      credentialId: "cert-1",
      code: "NEW-CODE",
    }, {
      isAdminAuthorized: async () => false,
      parseInput: (input) => CredentialCodeUpdateSchema.safeParse(input),
      codeExists: async () => {
        codeLookups += 1;
        return false;
      },
      update: async () => {
        updates += 1;
        return true;
      },
    });
    assert.deepEqual(result, { success: false, error: "UNAUTHORIZED" });
    assert.equal(codeLookups, 0);
    assert.equal(updates, 0);
  });

  it("queries joined student names or standalone holder details for public verification", () => {
    const action = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    assert.match(action, /COALESCE\(s\.name, cert\.holder_name\) AS holder_name/);
    assert.match(action, /LEFT JOIN public\.students s ON s\.id = cert\.student_id/);
    assert.match(action, /cert\.holder_institution, cert\.trainer_name, cert\.hours/);
    assert.match(action, /cert\.result, cert\.location, cert\.signature_name/);
    assert.match(action, /COALESCE\(s\.name, mc\.holder_name\) AS holder_name/);
    assert.match(action, /mc\.member_since/);
    assert.match(action, /mc\.photo_url/);
  });

  it("treats a student-linked credential with a missing student as invalid", async () => {
    let recordedFailures = 0;
    const result = await executeCredentialVerification("ORPHANED-CERT", {
      peekLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      recordFailure: async () => {
        recordedFailures += 1;
      },
      findCertificate: async () => ({
        certificate_code: "ORPHANED-CERT",
        issued_at: "2026-12-24T00:00:00Z",
        revoked_at: null,
        student_id: "missing-student",
        holder_name: null,
      }),
      findMembershipCard: async () => null,
    });
    assert.deepEqual(result, { success: false, kind: "invalid", message: "Invalid Code" });
    assert.equal(recordedFailures, 1);
  });

  it("returns the added certificate and membership-card fields from verification", () => {
    const certificate = createVerifiedCredential("certificate", {
      certificate_code: "CERT-2026",
      issued_at: "2026-12-24T00:00:00Z",
      revoked_at: null,
      holder_name: "Taylor Example",
      holder_institution: "Example Institute",
      course_name: "Safety Leadership",
      trainer_name: "Jordan Trainer",
      hours: 16,
      result: "Pass",
      location: "London",
      signature_name: "Casey Director",
    });
    assert.equal(certificate.holderName, "Taylor Example");
    assert.equal(certificate.holderInstitution, "Example Institute");
    assert.equal(certificate.purpose, "Safety Leadership");
    assert.equal(certificate.trainerName, "Jordan Trainer");
    assert.equal(certificate.hours, 16);
    assert.equal(certificate.result, "Pass");
    assert.equal(certificate.location, "London");
    assert.equal(certificate.certificateNumber, "CERT-2026");
    assert.equal(certificate.signatureName, "Casey Director");
    assert.equal(certificate.validity, "Valid");

    const card = createVerifiedCredential("membership-card", {
      card_code: "MEM-2026",
      issued_at: "2026-12-24T00:00:00Z",
      revoked_at: null,
      validity_end: "2027-12-31",
      member_since: "2025-01-01",
      photo_url: "https://example.test/member.png",
      holder_name: "Taylor Example",
      holder_institution: "Example Institute",
    });
    assert.equal(card.holderName, "Taylor Example");
    assert.equal(card.holderInstitution, "Example Institute");
    assert.equal(card.certificateNumber, "MEM-2026");
    assert.equal(card.memberSince, "2025-01-01");
    assert.equal(card.expiry, "2027-12-31");
    assert.equal(card.photoUrl, "https://example.test/member.png");
    assert.equal(card.validity, "Valid");
  });

  it("keeps card photos optional, deletes failed uploads, and replaces old photos", async () => {
    let persistedPhotoUrl: string | null = "not-called";
    let uploadCalls = 0;
    const issueWithoutPhoto = await insertWithOptionalUpload(null, {
      upload: async () => {
        uploadCalls += 1;
        return "https://blob.test/unexpected.png";
      },
      persist: async (photoUrl) => {
        persistedPhotoUrl = photoUrl;
        return { success: true };
      },
      remove: async () => assert.fail("No photo should be removed when no photo was uploaded"),
    });
    assert.deepEqual(issueWithoutPhoto, { success: true });
    assert.equal(uploadCalls, 0);
    assert.equal(persistedPhotoUrl, null);

    const removedUrls: string[] = [];
    const replacement = await replaceStoredPhoto("https://blob.test/old.png", {
      upload: async () => "https://blob.test/new.png",
      persist: async () => ({ success: true }),
      remove: async (url) => {
        removedUrls.push(url);
      },
    });
    assert.deepEqual(replacement, { success: true });
    assert.deepEqual(removedUrls, ["https://blob.test/old.png"]);

    const failedReplacement = await replaceStoredPhoto("https://blob.test/retained.png", {
      upload: async () => "https://blob.test/orphan.png",
      persist: async () => ({ success: false, error: "NOT_FOUND" }),
      remove: async (url) => {
        removedUrls.push(url);
      },
    });
    assert.deepEqual(failedReplacement, { success: false, error: "NOT_FOUND" });
    assert.deepEqual(removedUrls, [
      "https://blob.test/old.png",
      "https://blob.test/orphan.png",
    ]);

    const file = new File(["certificate"], "certificate.pdf", { type: "application/pdf" });
    let cleanedUp = false;
    await assert.rejects(insertWithOptionalUpload(file, {
      upload: async () => "https://blob.test/failed-insert.pdf",
      persist: async () => {
        throw new Error("database insert failed");
      },
      remove: async (url) => {
        assert.equal(url, "https://blob.test/failed-insert.pdf");
        cleanedUp = true;
      },
    }), /database insert failed/);
    assert.equal(cleanedUp, true);
  });

  it("keeps Remove available for an existing card photo and calls its remover", () => {
    const input = { value: "old-member-photo.png" };
    let removeCalls = 0;
    const removeExistingPhoto = createCredentialPhotoRemoveHandler(
      null,
      () => assert.fail("An existing photo should not clear a newly selected file"),
      () => { removeCalls += 1; }
    );
    const hasPhoto = hasFileDropValue({
      selectedFileName: null,
      urlValue: "",
      previewSrc: "https://blob.test/existing-member-photo.png",
      fallbackSrc: "/logo.webp",
    });
    const TestButton = ({ onClick }: { onClick: () => void }) =>
      createElement("button", { type: "button", onClick }, "Remove");
    const control = hasPhoto
      ? createElement(TestButton, {
        onClick: () => handleFileDropRemove({ current: input }, removeExistingPhoto),
      })
      : null;

    assert.ok(control);
    const markup = renderToStaticMarkup(control);
    assert.match(markup, />Remove</);
    control.props.onClick();
    assert.equal(input.value, "");
    assert.equal(removeCalls, 1);

    input.value = "member-photo.png";
    resetFileInputIfCleared(null, input);
    assert.equal(input.value, "", "clearing the selected filename resets the native input for reuse");
  });

  it("verification marks revoked records and withholds their file URLs", async () => {
    const revokedCertificate = await executeCredentialVerification("BA-CERT-REVOKED", {
      peekLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      recordFailure: async () => assert.fail("Successful verifications must not record a failure"),
      findCertificate: async () => ({
        certificate_code: "BA-CERT-REVOKED",
        issued_at: "2026-12-24T20:00:00Z",
        revoked_at: "2026-12-24T21:00:00Z",
        course_name: "Safety Leadership",
        certificate_url: "https://example.test/certificate.pdf",
        holder_name: "Student",
      }),
      findMembershipCard: async () => null,
    });
    const revokedCard = await executeCredentialVerification("BA-CARD-REVOKED", {
      peekLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      recordFailure: async () => assert.fail("Successful verifications must not record a failure"),
      findCertificate: async () => null,
      findMembershipCard: async () => ({
        card_code: "BA-CARD-REVOKED",
        issued_at: "2026-12-24T20:00:00Z",
        revoked_at: "2026-12-24T21:00:00Z",
        card_url: "https://example.test/card.png",
        holder_name: "Student",
      }),
    });
    for (const verification of [revokedCertificate, revokedCard]) {
      assert.equal(verification.success, true);
      if (verification.success) {
        assert.equal(verification.validity, "Revoked");
        assert.equal(verification.assetUrl, null);
      }
    }
  });

  it("emits exact student-scoped SQL and bound IDs for owned credential reads", () => {
    const studentId = "11111111-1111-4111-8111-111111111111";
    const profileQuery = buildStudentProfileQuery(studentId);
    assert.equal(
      profileQuery.text.replace(/\s+/g, " ").trim(),
      "SELECT id, student_id, name, email, rank, membership_card_url, created_at FROM public.students WHERE id = $1::uuid LIMIT 1"
    );
    assert.deepEqual(profileQuery.params, [studentId]);

    const certificateQuery = buildStudentCertificatesQuery(studentId);
    assert.equal(
      certificateQuery.text.replace(/\s+/g, " ").trim(),
      "SELECT COALESCE(cert.course_name, c.title, 'Certificate') as title, COALESCE(c.category, 'Professional') as category, cert.certificate_code, CASE WHEN cert.revoked_at IS NULL THEN COALESCE(cert.certificate_url, c.certificate_template_url) ELSE NULL END as certificate_url, cert.issued_at, cert.revoked_at FROM public.certificates cert LEFT JOIN public.courses c ON cert.course_id::text = c.id::text WHERE cert.student_id = $1::uuid ORDER BY cert.issued_at DESC"
    );
    assert.deepEqual(certificateQuery.params, [studentId]);
    const membershipQuery = buildStudentMembershipCardQuery(studentId);
    assert.equal(
      membershipQuery.text.replace(/\s+/g, " ").trim(),
      "SELECT card_code, card_url, photo_url, holder_institution, member_since, validity_end, issued_at, revoked_at FROM public.membership_cards WHERE student_id = $1::uuid ORDER BY issued_at DESC LIMIT 1"
    );
    assert.deepEqual(membershipQuery.params, [studentId]);
    const cardClientSource = readFileSync(resolve("src/app/(portal)/dashboard/MembershipCard/MembershipCardClient.tsx"), "utf8");
    assert.match(cardClientSource, /profile\.card\?\.card_url \|\| profile\.membership_card_url/);
  });

  it("ships additive migration columns and shared rate-limit storage", () => {
    const migration = readFileSync(resolve("migrations/001_add_certificate_card_revocation.sql"), "utf8");
    assert.ok(migration.includes("ADD COLUMN IF NOT EXISTS course_name"));
    assert.ok(migration.includes("ADD COLUMN IF NOT EXISTS revoked_at"));
    assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.membership_cards"));
    assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.rate_limit_buckets"));
    const instructions = readFileSync(resolve("migrations/README.md"), "utf8");
    assert.ok(instructions.includes("before deploying"));
    assert.ok(instructions.includes("SELECT certificate_code, count(*)"));
  });

  it("ships standalone-holder columns additively and documents migration order", () => {
    const migration = readFileSync(resolve("migrations/002_standalone_credential_holders.sql"), "utf8");
    for (const column of [
      "holder_name text",
      "holder_institution text",
      "trainer_name text",
      "hours numeric",
      "result text",
      "location text",
      "signature_name text",
      "member_since date",
      "photo_url text",
    ]) {
      assert.ok(migration.includes(`ADD COLUMN IF NOT EXISTS ${column}`));
    }
    assert.equal((migration.match(/ALTER COLUMN student_id DROP NOT NULL/g) ?? []).length, 2);
    assert.ok(!/DROP\s+(?:COLUMN|TABLE)|RENAME\s+(?:COLUMN|TO)/i.test(migration));
    const instructions = readFileSync(resolve("migrations/README.md"), "utf8");
    assert.ok(instructions.indexOf("001_add_certificate_card_revocation.sql") < instructions.indexOf("002_standalone_credential_holders.sql"));
    assert.ok(instructions.includes("before deploying"));
  });

  it("adds a shared database code registry for cross-table uniqueness", () => {
    const migration = readFileSync(resolve("migrations/002_standalone_credential_holders.sql"), "utf8");
    assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.credential_code_registry"));
    assert.ok(migration.includes("credential_code text PRIMARY KEY"));
    assert.ok(migration.includes("CREATE TRIGGER certificates_code_registry_trigger"));
    assert.ok(migration.includes("CREATE TRIGGER membership_cards_code_registry_trigger"));
    assert.ok(migration.includes("ERRCODE = '23505'"));
  });

  it("matches membership-card student identifiers exactly without suffix matching", () => {
    const source = readFileSync(resolve("src/actions/admin-actions.ts"), "utf8");
    const start = source.indexOf("export async function updateStudentMembershipCard");
    const body = source.slice(start);
    assert.ok(body.includes("student_id = ${incomingId}"));
    assert.ok(!body.includes("incomingId.substring(1)"));
    assert.ok(!body.includes("student_id LIKE"));
  });
});

describe("Phase 2: Dead-end routes, assets, atomic save, and zod declaration", () => {
  it("redirects unauthenticated portal users to /login instead of /dashboard/login", () => {
    const src = readFileSync(resolve("src/app/(portal)/layout.tsx"), "utf8");
    assert.ok(src.includes("redirect('/login')"));
    assert.ok(!src.includes("/dashboard/login"));
  });

  it("removes dead admin links from ProfileDropdown", () => {
    const src = readFileSync(resolve("src/components/portal/ProfileDropdown.tsx"), "utf8");
    assert.ok(!src.includes("'/admin/users'"));
    assert.ok(!src.includes("'/admin/settings'"));
    assert.ok(src.includes("'/admin/courses'"));
    assert.ok(src.includes("'/admin'"));
  });

  it("fixes casing and removes dead paths in ACADEMY_HUB and ACADEMY_HUB_ITEMS", () => {
    const constantsSrc = readFileSync(resolve("src/lib/constants.ts"), "utf8");
    const hubStart = constantsSrc.indexOf("export const ACADEMY_HUB");
    const hubEnd = constantsSrc.indexOf("];", hubStart);
    const hubBlock = constantsSrc.slice(hubStart, hubEnd);
    assert.ok(hubBlock.includes("'/Membership'"));
    assert.ok(hubBlock.includes("'/Instructors'"));
    assert.ok(hubBlock.includes("'/courses'"));
    assert.ok(hubBlock.includes("'/about'"));
    assert.ok(hubBlock.includes("'/certifications'"));
    assert.ok(!hubBlock.includes("'/membership'"));
    assert.ok(!hubBlock.includes("'/instructors'"));
    assert.ok(!hubBlock.includes("'/programs'"));
    assert.ok(!hubBlock.includes("'/training-center'"));
    assert.ok(!hubBlock.includes("'/certificates'"));

    const itemsSrc = readFileSync(resolve("src/lib/AcademyHub.ts"), "utf8");
    assert.ok(!itemsSrc.includes("href: '#'"));
  });

  it("revalidates only real paths in admin-actions.ts and guards CourseDeploymentHub saves on error and course switch", () => {
    const adminSrc = readFileSync(resolve("src/actions/admin-actions.ts"), "utf8");
    assert.ok(!adminSrc.includes("revalidatePath('/academy')"));
    assert.ok(!adminSrc.includes("revalidatePath('/admin/users')"));
    assert.ok(!adminSrc.includes("revalidatePath('/admin/certificates')"));
    assert.ok(adminSrc.includes('return { success: false, error: "LESSONS_FETCH_FAILED" }'));
    assert.ok(!adminSrc.includes("catch { return []; }"));

    const hubSrc = readFileSync(resolve("src/components/admin/CourseDeploymentHub.tsx"), "utf8");
    assert.ok(hubSrc.includes("effectiveLessonsStatus !== 'loaded'"));
    assert.ok(hubSrc.includes("loadedCourseId === courseId"));
    assert.ok(hubSrc.includes("setLessonsStatus('error')"));
    assert.ok(hubSrc.includes("setLessonsRetryTick"));
    assert.ok(hubSrc.includes('effectiveLessonsStatus === "error"'));
    assert.ok(hubSrc.includes('lessonsStatus !== "loaded"') && hubSrc.includes("disabled={isDisabled}"));
  });

  it("places Instructors inside (public) layout and removes mismatched Dubai coordinates", () => {
    assert.ok(existsSync(resolve("src/app/(public)/Instructors/page.tsx")));
    assert.ok(!existsSync(resolve("src/app/Instructors/page.tsx")));

    const contactGridSrc = readFileSync(resolve("src/components/contact/ContactGrid.tsx"), "utf8");
    assert.ok(!contactGridSrc.includes("25.2048"));
    assert.ok(!contactGridSrc.includes("55.2708"));
  });

  it("removes placeholder Google Maps embeds and configures PNG + WebP favicons", () => {
    const contactGridSrc = readFileSync(resolve("src/components/contact/ContactGrid.tsx"), "utf8");
    assert.ok(!contactGridSrc.includes("maps/embed?pb="));

    assert.ok(existsSync(resolve("public/favicon-32x32.png")));
    assert.ok(existsSync(resolve("public/apple-touch-icon.png")));
    const layoutSrc = readFileSync(resolve("src/app/layout.tsx"), "utf8");
    assert.ok(!layoutSrc.includes("/favicon.ico"));
    assert.ok(layoutSrc.includes("/favicon-32x32.png"));
    assert.ok(layoutSrc.includes("/apple-touch-icon.png"));
    assert.ok(layoutSrc.includes("/logo.webp"));
  });

  it("declares zod directly in package.json at the lockfile version", () => {
    const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    assert.equal(pkg.dependencies?.zod, "4.6.7");
  });
});

function parseWebpDimensions(buf: Buffer): { width: number; height: number } {
  assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", "must be RIFF container");
  assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP", "must be WEBP format");

  const chunkType = buf.subarray(12, 16).toString("ascii");
  if (chunkType === "VP8X") {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunkType === "VP8 ") {
    // Lossy VP8 bitstream header starts at byte 20; frame tag is 3 bytes, start code 3 bytes.
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunkType === "VP8L") {
    // Lossless VP8L signature byte at 20 (0x2f), followed by 32-bit packed dimensions.
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }

  throw new Error(`Unsupported WebP chunk type: ${chunkType}`);
}

describe("Phase 3: Production admin login, health, error boundaries, and hero image limits", () => {
  it("allows britishacademy-ss.online origins for Server Actions in next.config.ts", () => {
    const configSrc = readFileSync(resolve("next.config.ts"), "utf8");
    const allowedStart = configSrc.indexOf("allowedOrigins");
    assert.ok(allowedStart > -1, "allowedOrigins must exist");
    const allowedEnd = configSrc.indexOf("]", allowedStart);
    const block = configSrc.slice(allowedStart, allowedEnd);
    assert.ok(block.includes("britishacademy-ss.online"));
    assert.ok(block.includes("www.britishacademy-ss.online"));
  });

  it("caps all three hero WebP images at <= 2400px and < 1.2 MB", () => {
    const maxBytes = 1.2 * 1024 * 1024;
    const heroFiles = [
      "public/hero-digital-overlay-technology.webp",
      "public/hero-double-exposure-methodology.webp",
      "public/hero-global-network.webp",
    ];

    for (const relPath of heroFiles) {
      const buf = readFileSync(resolve(relPath));
      assert.ok(buf.length < maxBytes, `${relPath} exceeds 1.2 MB (${buf.length} bytes)`);
      const { width, height } = parseWebpDimensions(buf);
      assert.ok(width > 0 && width <= 2400, `${relPath} width ${width} out of range`);
      assert.ok(height > 0 && height <= 2400, `${relPath} height ${height} out of range`);
    }
  });

  it("includes admin/global error boundaries, health route, and required env checker", () => {
    assert.ok(existsSync(resolve("src/app/admin/error.tsx")));
    assert.ok(existsSync(resolve("src/app/global-error.tsx")));
    assert.ok(existsSync(resolve("src/app/api/health/route.ts")));

    const envSrc = readFileSync(resolve("src/lib/env.ts"), "utf8");
    for (const key of ["DATABASE_URL", "SESSION_SECRET", "ADMIN_SECRET", "RESEND_API_KEY"]) {
      assert.ok(envSrc.includes(key), `env.ts must name ${key}`);
    }
  });

  it("wraps verifyAdminUplink in try/catch and navigates via window.location.assign", () => {
    const loginSrc = readFileSync(resolve("src/app/admin/login/page.tsx"), "utf8");
    assert.ok(loginSrc.includes("try {") && loginSrc.includes("verifyAdminUplink(pass)"));
    assert.ok(loginSrc.includes("catch"));
    assert.ok(loginSrc.includes("window.location.assign('/admin/courses')"));
  });

  it("constructs Resend only inside function bodies in portal-auth.ts, never at module scope", () => {
    const authSrc = readFileSync(resolve("src/actions/portal-auth.ts"), "utf8");
    const firstExportFn = authSrc.indexOf("export async function ");
    assert.ok(firstExportFn > -1, "portal-auth.ts must contain exported async functions");
    const moduleScope = authSrc.slice(0, firstExportFn);
    assert.ok(
      !moduleScope.includes("new Resend("),
      "portal-auth.ts must not construct Resend at module scope"
    );
    assert.ok(
      authSrc.slice(firstExportFn).includes("new Resend("),
      "Resend must still be constructed inside the email-sending function body"
    );
  });

  it("loads src/lib/db.ts lazily without DATABASE_URL and throws only on first use", () => {
    const env = { ...process.env };
    delete env.DATABASE_URL;
    const dbUrl = pathToFileURL(resolve("src/lib/db.ts")).href;

    // 1. Importing without DATABASE_URL must succeed with no throw.
    const importCheck = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const mod = await import(${JSON.stringify(dbUrl)}); console.log(typeof mod.sql);`,
      ],
      { env, encoding: "utf8" }
    ).trim();
    assert.equal(importCheck, "function");

    // 2. First actual use without DATABASE_URL must throw an error naming DATABASE_URL.
    const useCheck = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { sql } = await import(${JSON.stringify(dbUrl)});
         try {
           await sql\`SELECT 1\`;
           console.log("NO_THROW");
         } catch (err) {
           console.log(err instanceof Error ? err.message : String(err));
         }`,
      ],
      { env, encoding: "utf8" }
    ).trim();
    assert.match(useCheck, /DATABASE_URL/);
  });

  it("distinguishes credential upload failures from missing-migration and database errors", async () => {
    let persisted = false;
    let removed = false;
    const dummyFile = new File(["test"], "cert.pdf", { type: "application/pdf" });
    const uploadResult = await insertWithOptionalUpload(dummyFile, {
      upload: async () => { throw new Error("Blob store unavailable"); },
      persist: async () => { persisted = true; return { success: true as const }; },
      remove: async () => { removed = true; },
    });
    assert.deepEqual(uploadResult, { success: false, error: "UPLOAD_FAILED" });
    assert.equal(persisted, false);
    assert.equal(removed, false);

    assert.equal(classifyCredentialDbError({ code: "42703" }, "CERTIFICATE_ISSUE_FAILED"), "DATABASE_MIGRATION_MISSING");
    assert.equal(classifyCredentialDbError({ code: "42P01" }, "MEMBERSHIP_CARD_ISSUE_FAILED"), "DATABASE_MIGRATION_MISSING");
    assert.equal(classifyCredentialDbError({ code: "23505" }, "CERTIFICATE_ISSUE_FAILED"), "CODE_ALREADY_IN_USE");
    assert.equal(classifyCredentialDbError({ code: "23514" }, "CERTIFICATE_ISSUE_FAILED"), "INVALID_INPUT");
    assert.equal(classifyCredentialDbError(new Error("boom"), "CERTIFICATE_ISSUE_FAILED"), "CERTIFICATE_ISSUE_FAILED");
    assert.equal(classifyCredentialDbError(new Error("boom"), "MEMBERSHIP_CARD_ISSUE_FAILED"), "MEMBERSHIP_CARD_ISSUE_FAILED");

    assert.ok(existsSync(resolve("scripts/migrate.mjs")));
  });

  it("maps membership card upload and migration failures to specific error codes", () => {
    const src = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    assert.ok(src.includes('"CARD_PHOTO_UPLOAD_FAILED"'));
    assert.ok(src.includes('classifyCredentialDbError(error, "MEMBERSHIP_CARD_ISSUE_FAILED")'));
    assert.ok(src.includes('"CERTIFICATE_UPLOAD_FAILED"'));
    assert.ok(src.includes('classifyCredentialDbError(error, "CERTIFICATE_ISSUE_FAILED")'));
  });

  it("ships pg_trgm indexes and caps concurrent student searches", () => {
    const mig = readFileSync(resolve("migrations/005_student_search_trgm_index.sql"), "utf8");
    assert.match(mig, /pg_trgm/i);
    assert.match(mig, /gin\s*\(\s*lower\(name\)\s+gin_trgm_ops\s*\)/i);
    assert.match(mig, /gin\s*\(\s*lower\(email\)\s+gin_trgm_ops\s*\)/i);
    assert.match(mig, /gin\s*\(\s*lower\(student_id\)\s+gin_trgm_ops\s*\)/i);

    const actions = readFileSync(resolve("src/actions/credential-actions.ts"), "utf8");
    assert.ok(actions.includes("MAX_CONCURRENT_STUDENT_SEARCHES"));
    assert.ok(actions.includes("lower(name) LIKE"));
    assert.ok(actions.includes("max(64)"));
  });

  it("treats archived certificates and membership cards as invalid on verification", async () => {
    const certResult = await executeCredentialVerification("BA-CERT-ARCHIVED", {
      peekLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      recordFailure: async () => {},
      findCertificate: async () => ({
        certificate_code: "BA-CERT-ARCHIVED",
        holder_name: "Archived Holder",
        issued_at: "2026-01-01T00:00:00Z",
        revoked_at: null,
        archived_at: "2026-02-01T00:00:00Z",
      }),
      findMembershipCard: async () => null,
    });
    assert.equal(certResult.success, false);
    assert.equal(certResult.kind, "invalid");

    const cardResult = await executeCredentialVerification("BA-CARD-ARCHIVED", {
      peekLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      recordFailure: async () => {},
      findCertificate: async () => null,
      findMembershipCard: async () => ({
        card_code: "BA-CARD-ARCHIVED",
        holder_name: "Archived Member",
        issued_at: "2026-01-01T00:00:00Z",
        revoked_at: null,
        archived_at: "2026-02-01T00:00:00Z",
      }),
    });
    assert.equal(cardResult.success, false);
    assert.equal(cardResult.kind, "invalid");
  });

  it("casts membership card DATE columns to text and renders valid, revoked, and standalone cards safely", () => {
    const pageSrc = readFileSync(resolve("src/app/admin/membership-cards/page.tsx"), "utf8");
    assert.match(pageSrc, /validity_end::text AS validity_end/);
    assert.match(pageSrc, /member_since::text AS member_since/);
    assert.match(pageSrc, /revoked_at::text AS revoked_at/);
    assert.match(pageSrc, /archived_at::text AS archived_at/);

    const certPageSrc = readFileSync(resolve("src/app/admin/certificates/page.tsx"), "utf8");
    assert.match(certPageSrc, /revoked_at::text AS revoked_at/);
    assert.match(certPageSrc, /archived_at::text AS archived_at/);

    const adminSrc = readFileSync(resolve("src/components/admin/CredentialAdmin.tsx"), "utf8");
    assert.match(adminSrc, /function formatDateOnly\(/);
    assert.match(adminSrc, /Member since \{formatDateOnly\(card\.member_since\)\}/);
    assert.match(adminSrc, /Valid until \$\{formatDateOnly\(card\.validity_end\)\}/);
    assert.match(adminSrc, /View attached file/);
    assert.match(adminSrc, /getDisabledIssueReason\(fieldErrors\)/);
    assert.match(adminSrc, /CREDENTIAL_REVOKED/);
  });
});
