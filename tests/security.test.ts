import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  computeServerCourseProgress,
  parseStoredCompletedLessons,
} from "../src/lib/progress.ts";
import { escapeHtml, getSafeVideoEmbedUrl } from "../src/lib/security.ts";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  resetRateLimitStore,
} from "../src/lib/rate-limit.ts";

describe("Fix 1: Server-side course progress & certificate eligibility", () => {
  const lessons = [
    { id: "l-1", title: "Module 1: Intro" },
    { id: "l-2", title: "Module 2: Risk" },
    { id: "l-3", title: "Module 3: Response" },
  ];

  it("ignores fake or unknown lesson IDs and duplicate entries", () => {
    const res = computeServerCourseProgress(
      lessons,
      JSON.stringify(["l-1", "l-1", "fake-id", "Module 1: Intro"])
    );
    assert.equal(res.totalLessons, 3);
    assert.equal(res.completedCount, 1);
    assert.equal(res.progress, 33);
    assert.equal(res.shouldIssueCertificate, false);
  });

  it("only sets shouldIssueCertificate when all DB lessons are completed", () => {
    const step1 = computeServerCourseProgress(lessons, "", { toggleLessonKey: "l-1" });
    assert.equal(step1.progress, 33);
    assert.equal(step1.shouldIssueCertificate, false);

    const step2 = computeServerCourseProgress(
      lessons,
      JSON.stringify(step1.completedLessons),
      { toggleLessonKey: "l-2" }
    );
    assert.equal(step2.progress, 67);
    assert.equal(step2.shouldIssueCertificate, false);

    const step3 = computeServerCourseProgress(
      lessons,
      JSON.stringify(step2.completedLessons),
      { toggleLessonKey: "l-3" }
    );
    assert.equal(step3.progress, 100);
    assert.equal(step3.completedCount, 3);
    assert.equal(step3.shouldIssueCertificate, true);
  });

  it("never issues a certificate when course has zero lessons", () => {
    const res = computeServerCourseProgress([], JSON.stringify(["l-1"]));
    assert.equal(res.totalLessons, 0);
    assert.equal(res.progress, 0);
    assert.equal(res.shouldIssueCertificate, false);
  });

  it("supports legacy comma-separated stored status and reset", () => {
    assert.deepEqual(
      parseStoredCompletedLessons("Module 1: Intro, Module 2: Risk"),
      ["Module 1: Intro", "Module 2: Risk"]
    );
    const resetRes = computeServerCourseProgress(
      lessons,
      JSON.stringify(["Module 1: Intro", "Module 2: Risk"]),
      { reset: true }
    );
    assert.equal(resetRes.completedCount, 0);
    assert.equal(resetRes.progress, 0);
    assert.equal(resetRes.shouldIssueCertificate, false);
  });

  it("updateLessonProgress does not accept client-supplied totalLessons or completedLessonsCount", () => {
    const src = readFileSync(resolve("src/actions/academy-actions.ts"), "utf8");
    const match = src.match(/export async function updateLessonProgress\([\s\S]*?\)/);
    assert.ok(match, "updateLessonProgress signature should exist");
    assert.ok(!match[0].includes("totalLessons"), "must not accept totalLessons");
    assert.ok(!match[0].includes("completedLessonsCount"), "must not accept completedLessonsCount");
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

describe("Fix 3: HTML escaping and strict video embed allowlist", () => {
  it("escapes HTML special characters in contact email fields", () => {
    const payload = `<script>alert("xss" & 'evil')</script>`;
    assert.equal(
      escapeHtml(payload),
      "&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;evil&#39;)&lt;/script&gt;"
    );
  });

  it("accepts only HTTPS embed URLs from YouTube, YouTube-NoCookie, and Vimeo", () => {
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
  });

  it("rejects raw iframe HTML, javascript:, http:, and untrusted hosts", () => {
    assert.equal(
      getSafeVideoEmbedUrl('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>'),
      null
    );
    assert.equal(getSafeVideoEmbedUrl("javascript:alert(1)"), null);
    assert.equal(getSafeVideoEmbedUrl("http://www.youtube.com/embed/dQw4w9WgXcQ"), null);
    assert.equal(getSafeVideoEmbedUrl("https://evil.com/embed/dQw4w9WgXcQ"), null);
    assert.equal(getSafeVideoEmbedUrl("https://youtube.com.evil.com/embed/dQw4w9WgXcQ"), null);
    assert.equal(getSafeVideoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), null);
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

describe("Fix 4: Rate limiting on auth and contact", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("blocks requests over the fixed-window limit and resets after window expires", () => {
    const windowMs = 60_000;
    const t0 = 1_000_000;

    assert.equal(checkRateLimit("login:ip:1.2.3.4", 3, windowMs, t0).allowed, true);
    assert.equal(checkRateLimit("login:ip:1.2.3.4", 3, windowMs, t0 + 10).allowed, true);
    assert.equal(checkRateLimit("login:ip:1.2.3.4", 3, windowMs, t0 + 20).allowed, true);

    const blocked = checkRateLimit("login:ip:1.2.3.4", 3, windowMs, t0 + 30);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfterSeconds > 0);

    // Different identifier bucket stays independent.
    assert.equal(checkRateLimit("login:ip:5.6.7.8", 3, windowMs, t0 + 30).allowed, true);

    // Window expiry resets counter.
    assert.equal(checkRateLimit("login:ip:1.2.3.4", 3, windowMs, t0 + windowMs + 1).allowed, true);
  });

  it("extracts client IP safely from forwarding headers", () => {
    const h1 = new Headers({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" });
    assert.equal(getClientIpFromHeaders(h1), "203.0.113.10");

    const h2 = new Headers({ "x-real-ip": "198.51.100.7" });
    assert.equal(getClientIpFromHeaders(h2), "198.51.100.7");

    assert.equal(getClientIpFromHeaders(new Headers()), "unknown");
  });

  it("applies rate limiting to all five actions", () => {
    const authSrc = readFileSync(resolve("src/actions/portal-auth.ts"), "utf8");
    const contactSrc = readFileSync(resolve("src/actions/contact.ts"), "utf8");
    assert.ok(authSrc.includes("login:ip:") && authSrc.includes("login:id:"));
    assert.ok(authSrc.includes("admin-login:ip:") && authSrc.includes("admin-login:id:"));
    assert.ok(authSrc.includes("register:ip:") && authSrc.includes("register:email:"));
    assert.ok(authSrc.includes("reset:ip:") && authSrc.includes("reset:email:"));
    assert.ok(contactSrc.includes("contact:ip:") && contactSrc.includes("contact:email:"));
  });
});
