import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import AppShell from "@/components/admin/shell/AppShell";
import { CertificatesAdmin } from "@/components/admin/CredentialAdmin";

export const dynamic = "force-dynamic";

export default async function CertificatesAdminPage() {
  if (!(await isAdminAuthorized())) redirect("/admin/login");
  let courses: { id: string; title: string }[] = [];
  let certificates: {
    id: string;
    student_id: string | null;
    student_name: string;
    course_name: string;
    certificate_code: string;
    certificate_url: string | null;
    holder_institution: string | null;
    trainer_name: string | null;
    hours: number | string | null;
    result: string | null;
    location: string | null;
    signature_name: string | null;
    previous_code: string | null;
    code_changed_by: string | null;
    code_changed_by_role: string | null;
    code_changed_at: string | null;
    code_change_history: { previousCode: string; newCode: string; changedByRole: string; changedAt: string | null }[] | null;
    edit_history: { changedByRole: string; changedAt: string; changes: Record<string, { from: unknown; to: unknown }> }[] | null;
    revoked_at: string | null;
    archived_at: string | null;
  }[] = [];
  const loadCourses = async () => {
    try {
      return (await sql`SELECT id::text AS id, title FROM public.courses ORDER BY title ASC`) as unknown as typeof courses;
    } catch {
      return [];
    }
  };
  const loadCertificates = async () => {
    try {
      return (await sql`
        SELECT cert.id::text AS id,
               cert.student_id::text AS student_id,
               COALESCE(s.name, cert.holder_name, 'Unknown holder') AS student_name,
               COALESCE(cert.course_name, c.title, 'Unlinked') AS course_name,
               cert.certificate_code, cert.certificate_url,
               cert.revoked_at::text AS revoked_at,
               cert.archived_at::text AS archived_at,
               cert.holder_institution,
               cert.trainer_name, cert.hours, cert.result, cert.location, cert.signature_name,
               cert.previous_code, cert.code_changed_by, cert.code_changed_by_role,
               cert.code_changed_at::text AS code_changed_at,
               cert.code_change_history, cert.edit_history
        FROM public.certificates cert
        LEFT JOIN public.students s ON s.id = cert.student_id
        LEFT JOIN public.courses c ON c.id = cert.course_id
        ORDER BY cert.issued_at DESC
      `) as unknown as typeof certificates;
    } catch {
      try {
        return (await sql`
          SELECT cert.id::text AS id, cert.student_id::text AS student_id, s.name AS student_name,
                 COALESCE(cert.course_name, c.title, 'Unlinked') AS course_name,
                 cert.certificate_code, cert.certificate_url,
                 cert.revoked_at::text AS revoked_at,
                 NULL::text AS archived_at,
                 NULL::text AS holder_institution, NULL::text AS trainer_name,
                 NULL::numeric AS hours, NULL::text AS result, NULL::text AS location,
                 NULL::text AS signature_name, NULL::text AS previous_code,
                 NULL::text AS code_changed_by, NULL::text AS code_changed_by_role,
                 NULL::text AS code_changed_at,
                 NULL::jsonb AS code_change_history,
                 NULL::jsonb AS edit_history
          FROM public.certificates cert
          JOIN public.students s ON s.id = cert.student_id
          LEFT JOIN public.courses c ON c.id = cert.course_id
          ORDER BY cert.issued_at DESC
        `) as unknown as typeof certificates;
      } catch {
        return [];
      }
    }
  };
  [courses, certificates] = await Promise.all([loadCourses(), loadCertificates()]);
  return <AppShell current="certificates"><CertificatesAdmin courses={courses} certificates={certificates} /></AppShell>;
}
