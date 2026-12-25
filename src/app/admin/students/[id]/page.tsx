import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import AppShell from "@/components/admin/shell/AppShell";
import Badge from "@/components/admin/ui/Badge";
import Card from "@/components/admin/ui/Card";
import PageHeader from "@/components/admin/ui/PageHeader";
import { getButtonClasses } from "@/components/admin/ui/Button";

export const dynamic = "force-dynamic";

export default async function AdminStudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isAdminAuthorized())) redirect("/admin/login");
  const { id } = await params;

  const studentRows = await sql`
    SELECT id::text AS id, student_id, name, email, institution, photo_url,
           archived_at::text AS archived_at
    FROM public.students
    WHERE id::text = ${id}
    LIMIT 1
  `.catch(async () => {
    return sql`
      SELECT id::text AS id, student_id, name, email,
             NULL::text AS institution, NULL::text AS photo_url,
             NULL::text AS archived_at
      FROM public.students
      WHERE id::text = ${id}
      LIMIT 1
    `;
  });

  const student = studentRows[0] as {
    id: string;
    student_id: string;
    name: string;
    email: string;
    institution: string | null;
    photo_url: string | null;
    archived_at: string | null;
  } | undefined;

  if (!student) notFound();

  const [certificates, cards] = await Promise.all([
    sql`
      SELECT cert.id::text AS id, cert.certificate_code,
             COALESCE(cert.course_name, c.title, 'Unlinked') AS course_name,
             cert.issued_at::text AS issued_at,
             cert.revoked_at::text AS revoked_at,
             cert.archived_at::text AS archived_at
      FROM public.certificates cert
      LEFT JOIN public.courses c ON c.id = cert.course_id
      WHERE cert.student_id::text = ${student.id}
      ORDER BY cert.issued_at DESC
    `.catch(() => []),
    sql`
      SELECT mc.id::text AS id, mc.card_code,
             mc.validity_end::text AS validity_end,
             mc.revoked_at::text AS revoked_at,
             mc.archived_at::text AS archived_at
      FROM public.membership_cards mc
      WHERE mc.student_id::text = ${student.id}
      ORDER BY mc.issued_at DESC
    `.catch(() => []),
  ]);

  return (
    <AppShell current="students">
      <div className="flex flex-col gap-6">
        <PageHeader
          title={student.name}
          description={`${student.student_id} — ${student.email}`}
          action={
            <Link
              href="/admin/students"
              className={getButtonClasses({ variant: "secondary", size: "md" })}
            >
              Back to students
            </Link>
          }
        />

        <Card
          title="Student profile"
          action={student.archived_at ? <Badge variant="warning">Archived</Badge> : <Badge variant="success">Active</Badge>}
        >
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <dt className="ba-label text-ba-text-muted">Student ID</dt>
              <dd className="ba-body ba-tabular text-ba-text">{student.student_id}</dd>
            </div>
            <div>
              <dt className="ba-label text-ba-text-muted">Email</dt>
              <dd className="ba-body text-ba-text">{student.email}</dd>
            </div>
            <div>
              <dt className="ba-label text-ba-text-muted">Institution</dt>
              <dd className="ba-body text-ba-text">{student.institution || "Not recorded"}</dd>
            </div>
          </dl>
        </Card>

        <section className="flex flex-col gap-3">
          <h2 className="ba-title text-ba-text">Certificates ({certificates.length})</h2>
          {certificates.length === 0 ? (
            <Card title="No certificates" description="No certificates have been issued for this student yet." />
          ) : (
            certificates.map((cert) => {
              const row = cert as { id: string; certificate_code: string; course_name: string; revoked_at: string | null; archived_at: string | null };
              const status = row.archived_at ? "Archived" : row.revoked_at ? "Revoked" : "Valid";
              const variant = row.archived_at ? "warning" : row.revoked_at ? "danger" : "success";
              return (
                <Card
                  key={row.id}
                  title={row.course_name}
                  description={row.certificate_code}
                  action={<Badge variant={variant}>{status}</Badge>}
                >
                  <Link href={`/admin/certificates#cert-${row.id}`} className="ba-label text-ba-navy-800 underline hover:text-ba-navy-700">
                    Open in Certificates
                  </Link>
                </Card>
              );
            })
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="ba-title text-ba-text">Membership cards ({cards.length})</h2>
          {cards.length === 0 ? (
            <Card title="No membership cards" description="No membership cards have been issued for this student yet." />
          ) : (
            cards.map((card) => {
              const row = card as { id: string; card_code: string; validity_end: string | null; revoked_at: string | null; archived_at: string | null };
              const status = row.archived_at ? "Archived" : row.revoked_at ? "Revoked" : "Valid";
              const variant = row.archived_at ? "warning" : row.revoked_at ? "danger" : "success";
              return (
                <Card
                  key={row.id}
                  title={row.card_code}
                  description={row.validity_end ? `Valid until ${row.validity_end}` : "No expiry"}
                  action={<Badge variant={variant}>{status}</Badge>}
                >
                  <Link href={`/admin/membership-cards#card-${row.id}`} className="ba-label text-ba-navy-800 underline hover:text-ba-navy-700">
                    Open in Membership cards
                  </Link>
                </Card>
              );
            })
          )}
        </section>
      </div>
    </AppShell>
  );
}
