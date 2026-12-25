import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import { generateStudentId } from "@/lib/student-admin";
import AppShell from "@/components/admin/shell/AppShell";
import StudentsAdmin, { type AdminStudentRow } from "@/components/admin/StudentsAdmin";

export const dynamic = "force-dynamic";

export default async function AdminStudentsPage() {
  if (!(await isAdminAuthorized())) redirect("/admin/login");

  let students: AdminStudentRow[] = [];
  try {
    students = (await sql`
      SELECT s.id::text AS id,
             s.student_id,
             s.name,
             s.email,
             s.institution,
             s.photo_url,
             s.archived_at::text AS archived_at,
             s.edit_history,
             COALESCE(cert_counts.count, 0)::int AS certificate_count,
             COALESCE(card_counts.count, 0)::int AS card_count
      FROM public.students s
      LEFT JOIN (
        SELECT student_id, COUNT(*)::int AS count
        FROM public.certificates
        WHERE student_id IS NOT NULL
        GROUP BY student_id
      ) cert_counts ON cert_counts.student_id = s.id
      LEFT JOIN (
        SELECT student_id, COUNT(*)::int AS count
        FROM public.membership_cards
        WHERE student_id IS NOT NULL
        GROUP BY student_id
      ) card_counts ON card_counts.student_id = s.id
      ORDER BY lower(s.name) ASC
      LIMIT 200
    `) as unknown as AdminStudentRow[];
  } catch {
    try {
      students = (await sql`
        SELECT s.id::text AS id,
               s.student_id,
               s.name,
               s.email,
               NULL::text AS institution,
               NULL::text AS photo_url,
               NULL::text AS archived_at,
               NULL::jsonb AS edit_history,
               0::int AS certificate_count,
               0::int AS card_count
        FROM public.students s
        ORDER BY lower(s.name) ASC
        LIMIT 200
      `) as unknown as AdminStudentRow[];
    } catch {
      students = [];
    }
  }

  return (
    <AppShell current="students">
      <StudentsAdmin
        initialStudents={students}
        initialGeneratedId={generateStudentId()}
      />
    </AppShell>
  );
}
