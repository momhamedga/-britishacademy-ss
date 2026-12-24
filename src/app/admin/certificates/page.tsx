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
    student_name: string;
    course_name: string;
    certificate_code: string;
    revoked_at: string | null;
  }[] = [];
  try {
    courses = await sql`SELECT id::text AS id, title FROM public.courses ORDER BY title ASC` as unknown as typeof courses;
  } catch {}
  try {
    certificates = await sql`
      SELECT cert.id::text AS id, s.name AS student_name,
             COALESCE(cert.course_name, c.title, 'Unlinked') AS course_name,
             cert.certificate_code, cert.revoked_at
      FROM public.certificates cert
      JOIN public.students s ON s.id = cert.student_id
      LEFT JOIN public.courses c ON c.id = cert.course_id
      ORDER BY cert.issued_at DESC
    ` as unknown as typeof certificates;
  } catch {}
  return <AppShell current="certificates"><CertificatesAdmin courses={courses} certificates={certificates} /></AppShell>;
}
