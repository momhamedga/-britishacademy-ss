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

  // التعامل مع الخطأ خارج الـ try/catch
  if (errorState) {
    return (
      <div className="h-screen flex items-center justify-center bg-var(--background)">
        <h1 className="text-red-500 font-black italic uppercase">System_Failure: Uplink Lost</h1>
      </div>
    );
  }

  return (
    <AppShell current="courses">
      <CoursesControlPage initialCourses={courses} />
    </AppShell>
  );
}
