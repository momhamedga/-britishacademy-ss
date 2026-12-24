"use server"

import { z } from 'zod';
import { sql } from "@/lib/db";
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { Resend } from 'resend';
import { timingSafeEqual } from 'crypto';
import {
  AUTH_COOKIE,
  ADMIN_COOKIE,
  STUDENT_SESSION_MAX_AGE,
  ADMIN_SESSION_MAX_AGE,
  createStudentSessionToken,
  createAdminSessionToken,
  getCurrentStudentId,
} from '@/lib/session';
import { hashPassword, verifyPassword, isLegacyPlaintext } from '@/lib/password';
import { escapeHtml, getSafeRedirectPath } from '@/lib/security';
import { checkDatabaseRateLimit, peekDatabaseRateLimit, recordDatabaseRateLimitFailure, getClientIpFromHeaders } from '@/lib/rate-limit';

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 20;
const LOGIN_ID_LIMIT = 15;
const ADMIN_LOGIN_IP_LIMIT = 5;
const REGISTER_IP_LIMIT = 5;
const REGISTER_EMAIL_LIMIT = 3;
const RESET_IP_LIMIT = 5;
const RESET_EMAIL_LIMIT = 3;

async function isHttpsRequest(): Promise<boolean> {
  // Always mark cookies Secure in production regardless of client-supplied headers.
  if (process.env.NODE_ENV === 'production') return true;
  const headerList = await headers();
  const proto = headerList.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return proto === 'https';
}

// 1. Schema التحقق من البيانات
const LoginSchema = z.object({
  studentId: z.string().min(5, "IDENTITY VECTOR REQUIRED"),
  accessCode: z.string().min(4, "ACCESS CIPHER INVALID"),
});

/**
 * تسجيل الدخول للنظام
 */
export async function loginToPortal(prevState: unknown, formData: FormData) {
  const studentId = formData.get('studentId');
  const accessCode = formData.get('accessCode'); 
  const validated = LoginSchema.safeParse({ studentId, accessCode });

  if (!validated.success) {
    return { error: validated.error.issues?.[0]?.message || "Validation failed" };
  }

  const clientIp = getClientIpFromHeaders(await headers());
  const normalizedStudentId = validated.data.studentId.trim().toUpperCase();

  // Check without incrementing so successful logins are never counted against the user.
  const ipLimit = await peekDatabaseRateLimit(`login:ip:${clientIp}`, LOGIN_IP_LIMIT, RATE_LIMIT_WINDOW_MS);
  if (!ipLimit.allowed) {
    return { error: `Too many login attempts. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` };
  }

  const idLimit = await peekDatabaseRateLimit(`login:id:${normalizedStudentId}`, LOGIN_ID_LIMIT, RATE_LIMIT_WINDOW_MS);
  if (!idLimit.allowed) {
    return { error: `Too many login attempts. Please wait ${idLimit.retryAfterSeconds} seconds and try again.` };
  }

  let loginSuccessful = false;

  try {
    const students = await sql`
      SELECT id, student_id, access_code, name, rank
      FROM students
      WHERE student_id = ${validated.data.studentId}
      LIMIT 1
    `;

    const student = students[0];

    if (!student || !verifyPassword(validated.data.accessCode, student.access_code)) {
      await recordDatabaseRateLimitFailure(`login:ip:${clientIp}`, LOGIN_IP_LIMIT, RATE_LIMIT_WINDOW_MS);
      await recordDatabaseRateLimitFailure(`login:id:${normalizedStudentId}`, LOGIN_ID_LIMIT, RATE_LIMIT_WINDOW_MS);
      return { error: "ACCESS DENIED: IDENTITY NOT RECOGNIZED" };
    }

    // ترقية كلمات السر القديمة المخزنة نصياً إلى هاش عند أول تسجيل دخول ناجح
    if (isLegacyPlaintext(student.access_code)) {
      await sql`UPDATE students SET access_code = ${hashPassword(validated.data.accessCode)} WHERE id = ${student.id}`;
    }

    await sql`UPDATE students SET last_access = NOW() WHERE id = ${student.id}`;

    const cookieStore = await cookies();
    const isSecure = await isHttpsRequest();

    cookieStore.set(AUTH_COOKIE, await createStudentSessionToken(student.id), {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: STUDENT_SESSION_MAX_AGE,
      path: '/',
    });

    loginSuccessful = true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('NEXT_REDIRECT')) throw error;
    return { error: "TERMINAL OFFLINE: DATABASE CONNECTION FAILED" };
  }

  if (loginSuccessful) redirect('/dashboard');
}

/**
 * تحديث إعدادات الملف الشخصي
 */
export async function updateSettings(prevState: unknown, formData: FormData) {
  const name = formData.get('name') as string;
  const password = formData.get('password') as string;

  try {
    // 🛡️ الهوية تُشتق من الجلسة الموقّعة فقط، مش من حقل الفورم (كان بيسمح لأي حد يعدل حساب غيره)
    const studentId = await getCurrentStudentId();
    if (!studentId) return { error: "UNAUTHORIZED: SESSION EXPIRED OR INVALID" };

    await sql`UPDATE students SET name = ${name} WHERE id = ${studentId}`;

    if (password && password.trim() !== "") {
      await sql`UPDATE students SET access_code = ${hashPassword(password)} WHERE id = ${studentId}`;
    }

    revalidatePath('/dashboard/settings');
    revalidatePath('/dashboard');

    return { success: true, message: "IDENTITY SYNCED SUCCESSFULLY" };
  } catch (error) {
    console.error("🔴 Settings Update Error:", error);
    return { error: "TERMINAL ERROR: PROTOCOL SYNC FAILED" };
  }
}

/**
 * استعادة بيانات الدخول
 */
export async function requestPasswordReset(
  prevState: unknown,
  formData: FormData
): Promise<{ success: true; email: string; error?: undefined } | { success?: false; email?: undefined; error: string }> {
  const rawEmail = String(formData.get("email") ?? "").trim().toLowerCase();
  const parsedEmail = z.string().email().safeParse(rawEmail);

  const clientIp = getClientIpFromHeaders(await headers());
  const ipLimit = await checkDatabaseRateLimit(`reset:ip:${clientIp}`, RESET_IP_LIMIT, RATE_LIMIT_WINDOW_MS);
  if (!ipLimit.allowed) {
    return { error: `Too many recovery attempts. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` };
  }

  if (!parsedEmail.success) {
    return { error: "Please enter a valid email address." };
  }

  const email = parsedEmail.data;
  const emailLimit = await checkDatabaseRateLimit(`reset:email:${email}`, RESET_EMAIL_LIMIT, RATE_LIMIT_WINDOW_MS);
  if (!emailLimit.allowed) {
    return { error: `Too many recovery attempts. Please wait ${emailLimit.retryAfterSeconds} seconds and try again.` };
  }

  // Always return the same generic response whether or not the account exists,
  // and never overwrite access_code from an unauthenticated reset request.
  const genericResponse = { success: true as const, email };

  try {
    const result = await sql`
      SELECT id, name, student_id
      FROM students
      WHERE LOWER(email) = ${email}
      LIMIT 1
    `;

    const user = result[0];
    if (!user) {
      return genericResponse;
    }

    const safeName = escapeHtml(user.name);
    const safeStudentId = escapeHtml(user.student_id);

    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: 'Academy Terminal <info@britishacademy-ss.com>',
      to: [email],
      subject: '🔒 Identity Recovery Request Received',
      html: `
        <div style="background-color: #020617; color: white; padding: 40px; border: 2px solid #d4af37; border-radius: 15px; font-family: monospace;">
          <h2 style="color: #d4af37;">RECOVERY REQUEST RECEIVED</h2>
          <p>Agent: <strong>${safeName}</strong></p>
          <p>SYSTEM ID: <strong>${safeStudentId}</strong></p>
          <p style="color:#cbd5e1;font-size:13px;">Your access cipher has <strong>not</strong> been changed. For your security, please contact the academy administrator at info@britishacademy-ss.com to verify your identity and complete a password reset.</p>
        </div>
      `,
    });

    if (error) {
      console.error("Resend Technical Error:", error.message);
    }

    return genericResponse;
  } catch (e) {
    console.error("Critical System Crash:", e);
    return genericResponse;
  }
}
/**
 * تسجيل طالب جديد - (تم إصلاح خطأ الـ rows[0])
 */
export async function registerStudent(prevState: unknown, formData: FormData) {
  const name = formData.get('name') as string;
  const email = formData.get('email') as string;
  const password = formData.get('password') as string;
  const student_id = formData.get('student_id') as string;
  const callbackUrl = (formData.get('callbackUrl') as string) || '/dashboard';

  try {
    if (!name || !email || !student_id || !password) {
       return { error: "CRITICAL: INCOMPLETE DATA VECTOR" };
    }

    const clientIp = getClientIpFromHeaders(await headers());
    const normalizedEmail = email.trim().toLowerCase();

    const ipLimit = await checkDatabaseRateLimit(`register:ip:${clientIp}`, REGISTER_IP_LIMIT, RATE_LIMIT_WINDOW_MS);
    if (!ipLimit.allowed) {
      return { error: `Too many registration attempts. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` };
    }

    const emailLimit = await checkDatabaseRateLimit(`register:email:${normalizedEmail}`, REGISTER_EMAIL_LIMIT, RATE_LIMIT_WINDOW_MS);
    if (!emailLimit.allowed) {
      return { error: `Too many registration attempts. Please wait ${emailLimit.retryAfterSeconds} seconds and try again.` };
    }

    // 🛡️ فحص إذا كان الإيميل أو الـ ID موجود مسبقاً لمنع خطأ الـ Unique
    const existing = await sql`SELECT id FROM students WHERE email = ${email} OR student_id = ${student_id} LIMIT 1`;
    if (existing && existing.length > 0) {
      return { error: "IDENTITY VECTOR OR EMAIL ALREADY ASSIGNED" };
    }

    // التنفيذ مع جلب الـ ID المولد (UUID)
    const result = await sql`
      INSERT INTO students (name, email, student_id, access_code, rank, progress)
      VALUES (${name}, ${email}, ${student_id}, ${hashPassword(password)}, 'AGENT', 0)
      RETURNING id
    `;

    const newId = result[0]?.id;

    if (!newId) throw new Error("ID_GENERATION_FAILED");

    const cookieStore = await cookies();
    const isSecure = await isHttpsRequest();
    cookieStore.set(AUTH_COOKIE, await createStudentSessionToken(newId.toString()), {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: STUDENT_SESSION_MAX_AGE,
      path: '/',
    });

  } catch (error) {
    if (error instanceof Error && error.message.includes('NEXT_REDIRECT')) throw error;
    console.error("🔴 Registration Error Detail:", error);
    return { error: "TERMINAL ERROR: DATABASE SYNC FAILED" };
  }

  revalidatePath('/');
  // 🛡️ منع Open Redirect: نقبل مسارات داخلية فقط
  redirect(getSafeRedirectPath(callbackUrl));
}

/**
 * تسجيل الخروج
 */
export async function logout() {
  const cookieStore = await cookies();
  cookieStore.delete(AUTH_COOKIE);
  cookieStore.delete(ADMIN_COOKIE);
  cookieStore.delete("user_id"); // تنظيف الكوكي القديمة غير الموقّعة لو لسه موجودة عند مستخدمين قدامى
  redirect("/login");
}

export async function verifyAdminUplink(password: string) {
  try {
    const clientIp = getClientIpFromHeaders(await headers());
    // Key admin login on IP only, and count failed attempts only (never successful ones).
    const ipLimit = await peekDatabaseRateLimit(`admin-login:ip:${clientIp}`, ADMIN_LOGIN_IP_LIMIT, RATE_LIMIT_WINDOW_MS);
    if (!ipLimit.allowed) {
      return { success: false, error: `Too many admin login attempts. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` };
    }

    // هنا تسحب الباسورد من البيئة بأمان بدون PUBLIC
    const secretKey = process.env.ADMIN_SECRET;

    if (!secretKey) {
      console.error("🔴 CRITICAL: ADMIN_SECRET IS NOT SET IN ENVIRONMENT VARIABLES");
      return { success: false, error: "SYSTEM_MISCONFIGURATION" };
    }

    // مقارنة بزمن ثابت لمنع Timing Attacks على السر
    const provided = Buffer.from(password || "");
    const expected = Buffer.from(secretKey);
    const matches = provided.length === expected.length && timingSafeEqual(provided, expected);

    if (matches) {
      const cookieStore = await cookies();
      const isSecure = await isHttpsRequest();
      // كوكي موقّعة بـ HMAC بدل قيمة ثابتة "authorized" ممكن حد يبعتها يدوياً
      cookieStore.set(ADMIN_COOKIE, await createAdminSessionToken(), {
        path: "/",
        maxAge: ADMIN_SESSION_MAX_AGE,
        sameSite: "strict",
        secure: isSecure,
        httpOnly: true,
      });
      return { success: true };
    }

    await recordDatabaseRateLimitFailure(`admin-login:ip:${clientIp}`, ADMIN_LOGIN_IP_LIMIT, RATE_LIMIT_WINDOW_MS);
    return { success: false, error: "INVALID_ENCRYPTION_KEY" };
  } catch (err) {
    console.error("🔴 verifyAdminUplink Failed:", err);
    return { success: false, error: "ADMIN_LOGIN_FAILED" };
  }
}

export async function logoutAdmin() {
  const cookieStore = await cookies();
  const isSecure = await isHttpsRequest();

  // مسح الكوكي الـ httpOnly تماماً من جذورها
  cookieStore.set(ADMIN_COOKIE, "", {
    path: "/",
    maxAge: 0, // تنتهي فوراً
    sameSite: "strict",
    secure: isSecure,
    httpOnly: true,
  });

  return { success: true };
}