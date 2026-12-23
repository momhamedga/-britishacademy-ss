import Link from "next/link";
import AppShell from "@/components/admin/shell/AppShell";
import Card from "@/components/admin/ui/Card";
import PageHeader from "@/components/admin/ui/PageHeader";
import { getButtonClasses } from "@/components/admin/ui/Button";

export default function AdminDashboard() {
  return (
    <AppShell current="dashboard" hideSectionLabel>
      <PageHeader
        title="Dashboard"
        description="Manage the academy's courses."
      />

      <Card
        title="Courses"
        description="Create, edit and publish course content."
        action={
          <Link
            href="/admin/courses"
            className={getButtonClasses({ variant: "primary", size: "md" })}
          >
            Open courses
          </Link>
        }
      />
    </AppShell>
  );
}
