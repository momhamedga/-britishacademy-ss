"use server"
import { randomUUID } from "crypto";
import { sql } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { put } from "@vercel/blob";
import { isAdminAuthorized } from "@/lib/session";
import { classifyBlobConfigError, getPrivateBlobToken } from "@/lib/private-blob";

export async function upsertCourse(formData: FormData) {
  if (!(await isAdminAuthorized())) return { error: "UNAUTHORIZED" };

  const id = formData.get('id') as string;
  let imageUrl = formData.get('image_url') as string;
  const imageFile = formData.get('image_file') as File;
  
  let certificateTemplateUrl = formData.get('certificate_template_url') as string | null;
  const certificateFile = formData.get('certificate_file') as File;

  const lessonsDataRaw = formData.get('lessons_json') as string;
  const lessonsList = lessonsDataRaw ? JSON.parse(lessonsDataRaw) : [];

  // 🎯 تكتيك الحماية النووي: لو تعديل، جيب الداتا القديمة من الـ DB قبل أي تغيير
  let existingCourse: { image_url?: string; certificate_template_url?: string } | null = null;
  if (id) {
    try {
      const rows = await sql`SELECT image_url, certificate_template_url FROM courses WHERE id::text = ${id} LIMIT 1`;
      if (rows.length > 0) existingCourse = rows[0];
    } catch (e) { console.error("🔴 Failed to fetch existing course assets:", e); }
  }

  // 📡 بروتوكول معالجة كفر الدورة
  if (imageFile && imageFile.size > 0) {
    try {
      const blob = await put(`course-assets/${Date.now()}-${imageFile.name}`, imageFile, { access: 'public' });
      imageUrl = blob.url;
    } catch (e) { console.error(e); }
  } else if (id && (!imageUrl || imageUrl.trim() === "")) {
    // لو مفيش ملف جديد مبعوت، والحقل النصي فارغ، حافظ على الصورة القديمة من الـ DB
    imageUrl = existingCourse?.image_url || '/logo.webp';
  } else if (!imageUrl) {
    imageUrl = '/logo.webp';
  }

  // 📡 بروتوكول معالجة قالب الشهادة
  if (certificateFile && certificateFile.size > 0) {
    try {
      const certBlob = await put(`certificate-templates/${Date.now()}-${certificateFile.name}`, certificateFile, { access: 'public' });
      certificateTemplateUrl = certBlob.url;
    } catch (e) { console.error(e); }
  } else if (id && (!certificateTemplateUrl || certificateTemplateUrl.trim() === "")) {
    // لو مفيش ملف شهادة جديد مبعوت، حافظ على الشهادة القديمة المخرنة في الـ DB
    certificateTemplateUrl = existingCourse?.certificate_template_url || null;
  }

  const data = {
    title: formData.get('title'),
    slug: formData.get('slug'),
    category: formData.get('category'),
    duration: formData.get('duration'),
    level: formData.get('level'),
    instructor_name: formData.get('instructor_name'),
    price: parseFloat(formData.get('price') as string) || 0,
    image_url: imageUrl,
    certificate_template_url: certificateTemplateUrl,
    is_sia: formData.get('is_sia') === 'on' || formData.get('is_sia') === 'true',
    full_content: formData.get('full_content'),
  };

  try {
    const targetCourseId = id || randomUUID();
    const txQueries = [];

    if (id) {
      txQueries.push(
        sql`
          UPDATE courses SET 
            title=${data.title}, slug=${data.slug}, category=${data.category}, duration=${data.duration}, level=${data.level}, 
            instructor_name=${data.instructor_name}, price=${data.price}, image_url=${data.image_url}, 
            certificate_template_url=${data.certificate_template_url}, is_sia_accredited=${data.is_sia}, full_content=${data.full_content} 
          WHERE id::text = ${targetCourseId}
        `
      );

      if (data.certificate_template_url) {
        txQueries.push(
          sql`UPDATE public.certificates SET certificate_url = ${data.certificate_template_url} WHERE course_id::text = ${targetCourseId}`
        );
      }
    } else {
      txQueries.push(
        sql`
          INSERT INTO courses (id, title, slug, category, duration, level, instructor_name, price, image_url, certificate_template_url, is_sia_accredited, full_content) 
          VALUES (${targetCourseId}::uuid, ${data.title}, ${data.slug}, ${data.category}, ${data.duration}, ${data.level}, ${data.instructor_name}, ${data.price}, ${data.image_url}, ${data.certificate_template_url}, ${data.is_sia}, ${data.full_content})
        `
      );
    }

    // Update existing lessons in place, insert only new ones, and delete only removed ones
    // inside the same atomic transaction as the course row and certificate URL update.
    const existingLessonIds = new Set<string>();
    if (id) {
      const existingLessonRows = (await sql`
        SELECT id::text as id FROM public.lessons WHERE course_id::text = ${targetCourseId}
      `) as unknown as { id: string }[];
      for (const row of existingLessonRows) {
        existingLessonIds.add(row.id);
      }
    }
    const keptLessonIds = new Set<string>();
    const incomingLessons = Array.isArray(lessonsList) ? lessonsList : [];

    for (const lesson of incomingLessons) {
      const lessonId = typeof lesson.id === 'string' && lesson.id.trim() ? lesson.id.trim() : null;
      if (lessonId && existingLessonIds.has(lessonId)) {
        keptLessonIds.add(lessonId);
        txQueries.push(
          sql`
            UPDATE public.lessons
            SET title = ${lesson.title},
                description = ${lesson.description || null},
                video_url = ${lesson.video_url || null},
                duration = ${lesson.duration || '15 mins'}
            WHERE id::text = ${lessonId} AND course_id::text = ${targetCourseId}
          `
        );
      } else {
        txQueries.push(
          sql`
            INSERT INTO public.lessons (course_id, title, description, video_url, duration)
            VALUES (${targetCourseId}::uuid, ${lesson.title}, ${lesson.description || null}, ${lesson.video_url || null}, ${lesson.duration || '15 mins'})
          `
        );
      }
    }

    for (const existingId of existingLessonIds) {
      if (!keptLessonIds.has(existingId)) {
        txQueries.push(
          sql`
            DELETE FROM public.lessons
            WHERE id::text = ${existingId} AND course_id::text = ${targetCourseId}
          `
        );
      }
    }

    await sql.transaction(txQueries);

    revalidatePath('/');
    revalidatePath('/courses');
    revalidatePath('/admin');
    revalidatePath('/admin/courses');
    revalidatePath('/dashboard/certificates');
    return { success: true };
  } catch (e) { 
    console.error(e);
    return { error: "DB_SYNC_FAILED" }; 
  }
}

export async function deleteCourse(id: string) {
  if (!(await isAdminAuthorized())) return { error: "UNAUTHORIZED" };

  try {
    await sql`DELETE FROM courses WHERE id::text = ${id}`;
    revalidatePath('/');
    revalidatePath('/courses');
    revalidatePath('/admin');
    revalidatePath('/admin/courses');
    revalidatePath('/dashboard/certificates');
    return { success: true };
  } catch { return { error: "DELETE_FAILED" }; }
}

export async function getCourseLessonsForAdmin(courseId: string): Promise<
  | { success: true; data: { id: string; title: string; description: string | null; video_url: string | null; duration: string }[]; error?: undefined }
  | { success: false; data?: undefined; error: string }
> {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };

  try {
    const rows = await sql`SELECT id::text as id, title, description, video_url, duration FROM public.lessons WHERE course_id::text = ${courseId} ORDER BY created_at ASC`;
    return {
      success: true,
      data: rows as unknown as { id: string; title: string; description: string | null; video_url: string | null; duration: string }[],
    };
  } catch (error) {
    console.error("🔴 getCourseLessonsForAdmin Failed:", error);
    return { success: false, error: "LESSONS_FETCH_FAILED" };
  }
}

export async function updateUserRank(userId: string, newRank: 'AGENT' | 'INSTRUCTOR' | 'ADMIN') {
  if (!(await isAdminAuthorized())) return { error: "UNAUTHORIZED" };

  try {
    await sql`UPDATE students SET rank = ${newRank} WHERE id::text = ${userId}`;
    revalidatePath('/admin');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/profile');
    return { success: true };
  } catch { return { error: "RANK_UPDATE_FAILED" }; }
}

export async function issueCertificate(studentId: string, courseId: string, code: string) {
  if (!(await isAdminAuthorized())) return { error: "UNAUTHORIZED" };

  try {
    await sql`INSERT INTO certificates (student_id, course_id, certificate_code, issued_at) VALUES (${studentId}::uuid, ${courseId}::uuid, ${code}, NOW())`;
    revalidatePath('/dashboard/certificates');
    return { success: true };
  } catch { return { error: "CERTIFICATE_ISSUE_FAILED" }; }
}

export async function getAllStudentsForAdmin() {
  if (!(await isAdminAuthorized())) return [];

  try {
    const data = await sql`
      SELECT id, student_id, name, email, rank FROM public.students 
      ORDER BY created_at DESC
    `;
    return data;
  } catch (error) {
    console.error("FAILED_TO_FETCH_STUDENTS", error);
    return [];
  }
}

// 2. تحديث ورفع بطاقة العضوية الخاصة بالطالب المختار صراحة
export async function updateStudentMembershipCard(formData: FormData) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };

  try {
    const incomingId = formData.get('id') as string || formData.get('student_id') as string;
    let cardUrl = formData.get('card_url') as string;
    const cardFile = formData.get('card_file') as File | null;

    if (!incomingId) return { success: false, error: "MISSING_STUDENT_IDENTIFIER" };

    // 🎯 تفعيل التكتيك النووي: الرفع الفعلي لـ Vercel Blob إذا وجد ملف مرفوع
    if (cardFile && cardFile.size > 0) {
      try {
        const privateToken = getPrivateBlobToken();
        const blob = await put(`membership-cards/${Date.now()}-${cardFile.name}`, cardFile, { 
          access: 'private',
          ...(privateToken ? { token: privateToken } : {}),
        });
        cardUrl = blob.url;
      } catch (uploadError) {
        console.error("🔴 Vercel Blob Membership Upload Failed:", uploadError);
        return { success: false, error: classifyBlobConfigError(uploadError) ?? "UPLOAD_BLOB_FAILED" };
      }
    }

    if (!cardUrl || cardUrl === "/logo.webp") {
      return { success: false, error: "AWAITING_CARD_ASSET_INPUT" };
    }

    const studentRow = await sql`
      SELECT id FROM public.students 
      WHERE id::text = ${incomingId}
         OR student_id = ${incomingId}
      LIMIT 1
    `;

    if (studentRow.length === 0) return { success: false, error: "STUDENT_NOT_FOUND" };
    const realStudentUuid = studentRow[0].id;

    // تحديث العمود المفقود في قاعدة البيانات
    await sql`
      UPDATE public.students 
      SET membership_card_url = ${cardUrl}
      WHERE id = ${realStudentUuid}::uuid
    `;

    // تنظيف الكاش وإجبار النظام على جلب البيانات الحية
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/MembershipCard");
    
    return { success: true };
  } catch (error) {
    console.error("FAILED_TO_UPDATE_MEMBERSHIP_CARD", error);
    return { success: false, error: "DATABASE_ERROR" };
  }
}