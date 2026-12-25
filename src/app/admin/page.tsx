import Link from "next/link";
import AppShell from "@/components/admin/shell/AppShell";
import Card from "@/components/admin/ui/Card";
import PageHeader from "@/components/admin/ui/PageHeader";
import { getButtonClasses } from "@/components/admin/ui/Button";
import { sql } from "@/lib/db";
import { redirect } from "next/navigation";
import { isAdminAuthorized } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  if (!(await isAdminAuthorized())) redirect("/admin/login");
  let certificateCount = 0;
  let cardCount = 0;
  try {
    const [certRows, cardRows] = await Promise.all([
      sql`SELECT COUNT(*)::int AS count FROM public.certificates`,
      sql`SELECT COUNT(*)::int AS count FROM public.membership_cards`,
    ]);
    certificateCount = certRows[0]?.count ?? 0;
    cardCount = cardRows[0]?.count ?? 0;
  } catch {
    // The migration is intentionally optional at application startup.
  }

  return (
    <AppShell current="dashboard" hideSectionLabel>
      <PageHeader
        title="Dashboard"
        description="Manage the academy's courses, certificates and membership cards."
      />

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 items-stretch">
        <Card
          title="Courses"
          description="Create, edit and publish courses."
          className="h-full"
          footer={
            <Link
              href="/admin/courses"
              className={getButtonClasses({ variant: "primary", size: "md" })}
            >
              Open courses
            </Link>
          }
        />
        <Card
          title={`${certificateCount} Certificates`}
          description="Issue, edit and archive certificates."
          className="h-full"
          footer={
            <Link
              href="/admin/certificates"
              className={getButtonClasses({ variant: "primary", size: "md" })}
            >
              Open certificates
            </Link>
          }
        />
        <Card
          title={`${cardCount} Membership cards`}
          description="Issue, edit and archive membership cards."
          className="h-full"
          footer={
            <Link
              href="/admin/membership-cards"
              className={getButtonClasses({ variant: "primary", size: "md" })}
            >
              Open membership cards
            </Link>
          }
        />
      </div>
    </AppShell>
  );
}
