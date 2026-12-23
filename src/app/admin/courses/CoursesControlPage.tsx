"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { Course } from "@/types";
import CourseTable from "@/components/admin/CourseTable";
import CourseDeploymentHub from "@/components/admin/CourseDeploymentHub";
import Button from "@/components/admin/ui/Button";
import Card from "@/components/admin/ui/Card";
import PageHeader from "@/components/admin/ui/PageHeader";

export default function CoursesControlPage({
  initialCourses,
  hasError = false,
}: {
  initialCourses: Course[];
  hasError?: boolean;
}) {
  const [view, setView] = useState<"inventory" | "deploy">("inventory");
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const router = useRouter();

  const handleAction = (course: Course | null = null) => {
    setSelectedCourse(course);
    setView("deploy");
  };

  const sync = () => {
    router.refresh();
    setView("inventory");
  };

  if (hasError) {
    return (
      <div>
        <PageHeader
          title="Courses"
          description="Create, edit and publish course content."
        />
        <Card
          title="We couldn't load your courses."
          description="Check your connection and try again."
          action={
            <Button
              variant="primary"
              size="md"
              onClick={() => router.refresh()}
            >
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  return view === "inventory" ? (
    <div>
      <PageHeader
        title="Courses"
        description="Create, edit and publish course content."
        action={
          <Button variant="primary" size="md" onClick={() => handleAction()}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New course</span>
          </Button>
        }
      />

      <CourseTable
        initialCourses={initialCourses}
        onEdit={handleAction}
        onCreate={() => handleAction()}
      />
    </div>
  ) : (
    <CourseDeploymentHub initialData={selectedCourse} onBack={sync} />
  );
}
