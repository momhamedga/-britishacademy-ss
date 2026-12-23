import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import { Course } from "@/types";
import AppShell from "@/components/admin/shell/AppShell";
import CoursesControlPage from "./CoursesControlPage";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!(await isAdminAuthorized())) {
    redirect("/admin/login");
  }

  let courses: Course[] = [];
  let errorState = false;

  try {
    const data = await sql`SELECT * FROM courses ORDER BY created_at DESC`;
    courses = data as Course[];
  } catch (err) {
    console.error("DATABASE_ERROR:", err);
    errorState = true;
  }

  return (
    <AppShell current="courses">
      <CoursesControlPage initialCourses={courses} hasError={errorState} />
    </AppShell>
  );
}
