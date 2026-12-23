"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Image from "next/image";
import { MoreVertical, Plus, Search, Trash2 } from "lucide-react";
import { deleteCourse } from "@/actions/admin-actions";
import type { Course } from "@/types";
import Badge from "./ui/Badge";
import Button from "./ui/Button";
import Card from "./ui/Card";
import ConfirmDialog from "./ui/ConfirmDialog";
import Input from "./ui/Input";

const ACADEMY_LOGO_FALLBACK = "/logo.webp";

interface TableState {
  data: Course[];
  query: string;
}

type TableAction =
  | { type: "SET_SEARCH"; payload: string }
  | { type: "DELETE"; payload: string };

function reducer(state: TableState, action: TableAction): TableState {
  switch (action.type) {
    case "SET_SEARCH":
      return { ...state, query: action.payload };
    case "DELETE":
      return { ...state, data: state.data.filter((item) => item.id !== action.payload) };
    default:
      return state;
  }
}

function formatPriceAed(price: number): string {
  const numeric = Number.isFinite(Number(price)) ? Number(price) : 0;
  return `AED ${numeric.toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
}

function mapDeleteError(code?: string): string {
  if (code === "UNAUTHORIZED") {
    return "Your session has expired. Please sign in again.";
  }
  if (code === "DELETE_FAILED") {
    return "Couldn't delete this course. Please try again.";
  }
  return "Something went wrong. Please try again.";
}

function RowActionsMenu({
  courseTitle,
  onDeleteRequest,
}: {
  courseTitle: string;
  onDeleteRequest: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={menuRef} className="relative">
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Course actions for ${courseTitle}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
      >
        <MoreVertical className="h-4 w-4" aria-hidden="true" />
      </Button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-1 min-w-44 rounded-ba-sm border border-ba-border bg-white p-1 shadow-ba-md"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDeleteRequest();
            }}
            className="flex h-10 w-full items-center gap-2 rounded-ba-sm px-3 ba-label text-ba-danger hover:bg-ba-surface-2 cursor-pointer"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Delete course</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function CourseTable({
  initialCourses,
  onEdit,
  onCreate,
}: {
  initialCourses: Course[];
  onEdit: (course: Course) => void;
  onCreate?: () => void;
}) {
  const [state, dispatch] = useReducer(reducer, {
    data: initialCourses,
    query: "",
  });
  const [pendingDelete, setPendingDelete] = useState<Course | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const normalizedQuery = state.query.trim().toLowerCase();
  const filtered = state.data.filter(
    (course) =>
      course.title.toLowerCase().includes(normalizedQuery) ||
      course.instructor_name?.toLowerCase().includes(normalizedQuery)
  );

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const result = await deleteCourse(pendingDelete.id);
      if (result.success) {
        dispatch({ type: "DELETE", payload: pendingDelete.id });
        setPendingDelete(null);
      } else {
        console.error("Delete course failed:", result.error);
        setDeleteError(mapDeleteError(result.error));
      }
    } catch (err) {
      console.error("Delete course error:", err);
      setDeleteError("Something went wrong. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  const closeDeleteDialog = () => {
    if (isDeleting) return;
    setPendingDelete(null);
    setDeleteError(null);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Search bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ba-text-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={state.query}
            onChange={(event) =>
              dispatch({ type: "SET_SEARCH", payload: event.target.value })
            }
            placeholder="Search courses by title or instructor"
            aria-label="Search courses by title or instructor"
            className="pl-10"
          />
        </div>
        {state.query ? (
          <Button
            variant="ghost"
            size="md"
            onClick={() => dispatch({ type: "SET_SEARCH", payload: "" })}
          >
            Clear
          </Button>
        ) : null}
      </div>

      {/* Empty state: no courses at all */}
      {state.data.length === 0 ? (
        <Card
          title="No courses yet."
          description="Add your first course to get started."
          action={
            onCreate ? (
              <Button variant="primary" size="md" onClick={onCreate}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New course</span>
              </Button>
            ) : undefined
          }
        />
      ) : filtered.length === 0 ? (
        /* Empty state: search has no match */
        <Card
          title={`No courses match \u201C${state.query}\u201D.`}
          action={
            <Button
              variant="ghost"
              size="md"
              onClick={() => dispatch({ type: "SET_SEARCH", payload: "" })}
            >
              Clear search
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop table (768px and above) */}
          <div className="hidden md:block rounded-ba-md border border-ba-border bg-white shadow-ba-sm overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead className="bg-ba-surface-2 sticky top-0 z-10">
                <tr className="border-b border-ba-border">
                  <th scope="col" className="ba-label text-ba-text-muted px-4 py-3">
                    Course
                  </th>
                  <th scope="col" className="ba-label text-ba-text-muted px-4 py-3">
                    Students
                  </th>
                  <th scope="col" className="ba-label text-ba-text-muted px-4 py-3">
                    Duration
                  </th>
                  <th scope="col" className="ba-label text-ba-text-muted px-4 py-3">
                    Level
                  </th>
                  <th scope="col" className="ba-label text-ba-text-muted px-4 py-3">
                    Price
                  </th>
                  <th scope="col" className="ba-label text-ba-text-muted px-4 py-3 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((course) => {
                  const isFallback =
                    !course.image_url || course.image_url === ACADEMY_LOGO_FALLBACK;
                  return (
                    <tr
                      key={course.id}
                      className="h-12 border-b border-ba-border last:border-b-0 hover:bg-ba-surface-2"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-ba-sm border border-ba-border bg-ba-surface-2">
                            <Image
                              src={course.image_url || ACADEMY_LOGO_FALLBACK}
                              alt={course.title}
                              fill
                              sizes="48px"
                              className={
                                isFallback
                                  ? "object-contain p-2 opacity-60"
                                  : "object-cover"
                              }
                            />
                          </div>
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="ba-title text-ba-text truncate">
                                {course.title}
                              </span>
                              {course.is_sia_accredited ? (
                                <Badge variant="gold">SIA accredited</Badge>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="neutral">{course.category}</Badge>
                              <span className="ba-body text-ba-text-muted truncate">
                                {course.instructor_name || "No instructor assigned"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 ba-body ba-tabular text-ba-text">
                        {course.enrollment_count || 0}
                      </td>
                      <td className="px-4 py-3 ba-body text-ba-text whitespace-nowrap">
                        {course.duration}
                      </td>
                      <td className="px-4 py-3 ba-body text-ba-text whitespace-nowrap">
                        {course.level}
                      </td>
                      <td className="px-4 py-3 ba-body ba-tabular text-ba-text whitespace-nowrap">
                        {formatPriceAed(course.price)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onEdit(course)}
                          >
                            Edit
                          </Button>
                          <RowActionsMenu
                            courseTitle={course.title}
                            onDeleteRequest={() => {
                              setDeleteError(null);
                              setPendingDelete(course);
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards (below 768px) */}
          <div className="flex flex-col gap-4 md:hidden">
            {filtered.map((course) => {
              const isFallback =
                !course.image_url || course.image_url === ACADEMY_LOGO_FALLBACK;
              return (
                <section
                  key={course.id}
                  className="rounded-ba-md border border-ba-border bg-white p-4 shadow-ba-sm flex flex-col gap-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-ba-sm border border-ba-border bg-ba-surface-2">
                      <Image
                        src={course.image_url || ACADEMY_LOGO_FALLBACK}
                        alt={course.title}
                        fill
                        sizes="48px"
                        className={
                          isFallback
                            ? "object-contain p-2 opacity-60"
                            : "object-cover"
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="ba-title text-ba-text">{course.title}</h3>
                        {course.is_sia_accredited ? (
                          <Badge variant="gold">SIA accredited</Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="neutral">{course.category}</Badge>
                        <span className="ba-body text-ba-text-muted">
                          {course.instructor_name || "No instructor assigned"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 border-y border-ba-border py-3">
                    <div>
                      <dt className="ba-label text-ba-text-muted">Students</dt>
                      <dd className="ba-body ba-tabular text-ba-text">
                        {course.enrollment_count || 0}
                      </dd>
                    </div>
                    <div>
                      <dt className="ba-label text-ba-text-muted">Duration</dt>
                      <dd className="ba-body text-ba-text">{course.duration}</dd>
                    </div>
                    <div>
                      <dt className="ba-label text-ba-text-muted">Level</dt>
                      <dd className="ba-body text-ba-text">{course.level}</dd>
                    </div>
                    <div>
                      <dt className="ba-label text-ba-text-muted">Price</dt>
                      <dd className="ba-body ba-tabular text-ba-text">
                        {formatPriceAed(course.price)}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex items-center gap-3">
                    <Button
                      variant="secondary"
                      size="md"
                      fullWidth
                      onClick={() => onEdit(course)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      size="md"
                      fullWidth
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(course);
                      }}
                    >
                      Delete course
                    </Button>
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete ? `Delete \u201C${pendingDelete.title}\u201D?` : ""}
        body="This permanently removes the course and its lessons. This cannot be undone."
        cancelLabel="Cancel"
        confirmLabel="Delete course"
        loading={isDeleting}
        error={deleteError}
        onCancel={closeDeleteDialog}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
