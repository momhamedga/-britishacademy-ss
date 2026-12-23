import PageHeader from "@/components/admin/ui/PageHeader";

export default function CoursesLoading() {
  return (
    <div className="ba-admin min-h-screen bg-ba-surface p-4 md:p-8">
      <div className="ba-content">
        <PageHeader
          title="Courses"
          description="Create, edit and publish course content."
        />
        <div
          role="status"
          aria-label="Loading courses"
          className="rounded-ba-md border border-ba-border bg-white shadow-ba-sm overflow-hidden"
        >
          <div className="h-12 bg-ba-surface-2 border-b border-ba-border" />
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="flex h-16 items-center gap-4 border-b border-ba-border px-4 last:border-b-0 animate-pulse"
            >
              <div className="h-12 w-12 shrink-0 rounded-ba-sm bg-ba-surface-3" />
              <div className="flex-1 flex flex-col gap-2">
                <div className="h-4 w-48 rounded-ba-sm bg-ba-surface-3" />
                <div className="h-3 w-32 rounded-ba-sm bg-ba-surface-2" />
              </div>
              <div className="hidden md:block h-4 w-12 rounded-ba-sm bg-ba-surface-2" />
              <div className="hidden md:block h-4 w-16 rounded-ba-sm bg-ba-surface-2" />
              <div className="hidden md:block h-4 w-16 rounded-ba-sm bg-ba-surface-2" />
              <div className="hidden md:block h-4 w-20 rounded-ba-sm bg-ba-surface-2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
