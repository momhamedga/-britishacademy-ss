import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  computeServerCourseProgress,
  executeUpdateLessonProgress,
  parseStoredCompletedLessons,
  type LessonRecord,
} from "../src/lib/progress.ts";
import { escapeHtml, getSafeVideoEmbedUrl } from "../src/lib/security.ts";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  getRateLimitBucketCount,
  peekRateLimit,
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
    assert.equal(res.shouldIssueCertificate, false);
  });

  it("tracks duplicate lesson titles independently by lesson.id so certificates still unlock", () => {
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
    assert.equal(step1.shouldIssueCertificate, false);

    const step2 = computeServerCourseProgress(
      duplicateTitleLessons,
      JSON.stringify(step1.completedLessons),
      { toggleLessonKey: "dup-2" }
    );
    assert.deepEqual(step2.completedLessons, ["dup-1", "dup-2"]);
    assert.equal(step2.completedCount, 2);
    assert.equal(step2.progress, 100);
    assert.equal(step2.shouldIssueCertificate, true);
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

  it("never issues a certificate when course has zero lessons", () => {
    const res = computeServerCourseProgress([], JSON.stringify(["l-1"]));
    assert.equal(res.totalLessons, 0);
    assert.equal(res.progress, 0);
    assert.equal(res.shouldIssueCertificate, false);
  });

  it("executeUpdateLessonProgress rejects unauthenticated and unenrolled callers", async () => {
    let savedCount = 0;
    let certIssued = 0;

    const unauth = await executeUpdateLessonProgress("course-1", { lessonKey: "l-1" }, {
      getStudentId: async () => null,
      getEnrollmentStatus: async () => ({ status: null }),
      getCourseLessons: async () => lessons,
      saveProgress: async () => { savedCount += 1; },
      issueCertificateIfMissing: async () => { certIssued += 1; },
    });
    assert.deepEqual(unauth, { error: "UNAUTHORIZED" });

    const unenrolled = await executeUpdateLessonProgress("course-1", { lessonKey: "l-1" }, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => null,
      getCourseLessons: async () => lessons,
      saveProgress: async () => { savedCount += 1; },
      issueCertificateIfMissing: async () => { certIssued += 1; },
    });
    assert.deepEqual(unenrolled, { error: "NOT_ENROLLED" });

    assert.equal(savedCount, 0);
    assert.equal(certIssued, 0);
  });

  it("executeUpdateLessonProgress collapses duplicates and blocks forged client counts from issuing certificates", async () => {
    let currentStatus: string | null = JSON.stringify(["l-1", "l-1", "fake-lesson"]);
    let lastProgress = 0;
    let certIssued = 0;

    // Even if a caller smuggles totalLessons/completedLessonsCount in the action payload,
    // they are ignored and only the server's DB lessons and completions count.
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
      issueCertificateIfMissing: async () => {
        certIssued += 1;
      },
    });

    assert.equal("success" in res && res.success, true);
    assert.equal(lastProgress, 67);
    assert.equal(certIssued, 0);
    assert.deepEqual(JSON.parse(currentStatus!), ["l-1", "l-2"]);

    // Completing the final real DB lesson now reaches 3/3 = 100% and issues the certificate.
    const finalRes = await executeUpdateLessonProgress("course-1", { lessonKey: "l-3" }, {
      getStudentId: async () => "student-1",
      getEnrollmentStatus: async () => ({ status: currentStatus }),
      getCourseLessons: async () => lessons,
      saveProgress: async (_studentId, _courseId, progress, statusJson) => {
        lastProgress = progress;
        currentStatus = statusJson;
      },
      issueCertificateIfMissing: async () => {
        certIssued += 1;
      },
    });
    assert.equal("success" in finalRes && finalRes.success, true);
    assert.equal(lastProgress, 100);
    assert.equal(certIssued, 1);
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
    assert.ok(body.includes("checkRateLimit(`reset:ip:"), "must rate limit by IP");
    assert.ok(body.includes("checkRateLimit(`reset:email:"), "must rate limit by email");
    assert.ok(body.includes("genericResponse"), "must return a generic response regardless of existence");
  });
});

describe("Fix 3: HTML escaping and video embed URL normalization", () => {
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

  it("prefers x-real-ip and uses the last x-forwarded-for entry so rotating the first XFF entry has no effect", () => {
    const spoof1 = new Headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9" });
    const spoof2 = new Headers({ "x-forwarded-for": "198.51.100.2, 203.0.113.9" });
    assert.equal(getClientIpFromHeaders(spoof1), "203.0.113.9");
    assert.equal(getClientIpFromHeaders(spoof2), "203.0.113.9");

    const withRealIp = new Headers({
      "x-real-ip": "192.0.2.55",
      "x-forwarded-for": "198.51.100.99, 203.0.113.9",
    });
    assert.equal(getClientIpFromHeaders(withRealIp), "192.0.2.55");
  });

  it("admin login has no constant global bucket and cookies stay Secure in production", () => {
    const authSrc = readFileSync(resolve("src/actions/portal-auth.ts"), "utf8");
    assert.ok(!authSrc.includes("admin-login:id:admin-uplink"));
    assert.ok(authSrc.includes("peekRateLimit(`admin-login:ip:"));
    assert.ok(authSrc.includes("recordRateLimitFailure(`admin-login:ip:"));
    assert.ok(authSrc.includes("peekRateLimit(`login:ip:"));
    assert.ok(authSrc.includes("recordRateLimitFailure(`login:id:"));
    assert.ok(authSrc.includes("if (process.env.NODE_ENV === 'production') return true;"));
  });
});
