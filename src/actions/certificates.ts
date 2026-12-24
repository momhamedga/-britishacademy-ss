"use server"

import { getCurrentStudentId } from "@/lib/session";
import { buildStudentCertificatesQuery } from "@/lib/student-queries";
import type { StudentCertificate } from "@/types";

export async function getStudentCertificates() {
  try {
    const studentId = await getCurrentStudentId();
    if (!studentId) return { success: false, data: [] };

    const { sql } = await import("@/lib/db");

    const query = buildStudentCertificatesQuery(studentId);
    const data = await sql.query(query.text, query.params);

    return { success: true, data: (data || []) as unknown as StudentCertificate[] };
  } catch (error) {
    console.error("STUDENT_CERTIFICATES_LOAD_FAILED", error);
    return { success: false, data: [] };
  }
}

