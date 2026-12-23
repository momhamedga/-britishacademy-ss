"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { Plus, Trash2 } from "lucide-react";
import {
  deleteCourse,
  getAllStudentsForAdmin,
  getCourseLessonsForAdmin,
  updateStudentMembershipCard,
  upsertCourse,
} from "@/actions/admin-actions";
import type { Course } from "@/types";
import Button from "./ui/Button";
import Card from "./ui/Card";
import ConfirmDialog from "./ui/ConfirmDialog";
import FileDrop from "./ui/FileDrop";
import FormField from "./ui/FormField";
import Input from "./ui/Input";
import PageHeader from "./ui/PageHeader";
import Select from "./ui/Select";
import Textarea from "./ui/Textarea";
import Toggle from "./ui/Toggle";

const ACADEMY_LOGO_FALLBACK = "/logo.webp";

interface AdminStudent {
  id: string;
  name: string;
  student_id: string;
}

interface Lesson {
  id?: string;
  title: string;
  description?: string;
  video_url?: string;
  duration: string;
}

function mapActionError(code?: string): string {
  if (code === "UNAUTHORIZED") {
    return "Your session has expired. Please sign in again.";
  }
  if (code === "DB_SYNC_FAILED") {
    return "Couldn't save the course. Please try again.";
  }
  if (code === "DELETE_FAILED") {
    return "Couldn't delete this course. Please try again.";
  }
  return "Something went wrong. Please try again.";
}

export default function CourseDeploymentHub({
  initialData,
  onBack,
}: {
  initialData?: Partial<Course> | null;
  onBack: () => void;
}) {
  const courseId = initialData?.id ?? null;
  const isEditing = Boolean(courseId);

  // Course image state
  const [imageUrl, setImageUrl] = useState(
    initialData?.image_url && initialData.image_url !== ACADEMY_LOGO_FALLBACK
      ? initialData.image_url
      : ""
  );
  const [imagePreview, setImagePreview] = useState(
    initialData?.image_url || ACADEMY_LOGO_FALLBACK
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Certificate template state
  const [certUrl, setCertUrl] = useState(initialData?.certificate_template_url || "");
  const [certPreview, setCertPreview] = useState(
    initialData?.certificate_template_url || ACADEMY_LOGO_FALLBACK
  );
  const [selectedCertFile, setSelectedCertFile] = useState<File | null>(null);

  // Membership card state
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [cardUrl, setCardUrl] = useState("");
  const [cardPreview, setCardPreview] = useState(ACADEMY_LOGO_FALLBACK);
  const [selectedCardFile, setSelectedCardFile] = useState<File | null>(null);

  // Lessons state and load guard
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [lessonsStatus, setLessonsStatus] = useState<"loading" | "loaded" | "error">(
    courseId ? "loading" : "loaded"
  );
  const [loadedCourseId, setLoadedCourseId] = useState<string | null>(
    courseId ? null : ""
  );
  const [lessonsRetryTick, setLessonsRetryTick] = useState(0);

  // Save & delete UI state
  const [isSyncing, setIsSyncing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Guard against reusing a previous course's lessons if initialData changes without remounting.
  const isCurrentCourseLoaded = courseId
    ? lessonsStatus === "loaded" && loadedCourseId === courseId
    : true;
  const isCurrentCourseError = courseId
    ? lessonsStatus === "error" && loadedCourseId === courseId
    : false;
  const effectiveLessonsStatus: "loading" | "loaded" | "error" = !courseId
    ? "loaded"
    : isCurrentCourseLoaded
      ? "loaded"
      : isCurrentCourseError
        ? "error"
        : "loading";

  useEffect(() => {
    let active = true;
    async function loadInitialData() {
      if (courseId) {
        setLessons([]);
        setLessonsStatus("loading");
        setLoadedCourseId(courseId);
        try {
          const res = await getCourseLessonsForAdmin(courseId);
          if (!active) return;
          if (res.success) {
            setLessons(res.data as unknown as Lesson[]);
            setLessonsStatus("loaded");
          } else {
            setLessonsStatus("error");
          }
        } catch {
          if (active) setLessonsStatus("error");
        }
      } else if (active) {
        setLessons([]);
        setLessonsStatus("loaded");
        setLoadedCourseId("");
      }

      const allStudents = await getAllStudentsForAdmin();
      if (active && allStudents) {
        setStudents(allStudents as unknown as AdminStudent[]);
      }
    }
    loadInitialData();
    return () => {
      active = false;
    };
  }, [courseId, lessonsRetryTick]);

  const addLessonRow = () => {
    setLessons([
      ...lessons,
      { title: "", description: "", video_url: "", duration: "15 mins" },
    ]);
  };

  const removeLessonRow = (index: number) => {
    setLessons(lessons.filter((_, i) => i !== index));
  };

  const handleLessonChange = (
    index: number,
    field: keyof Lesson,
    value: string
  ) => {
    const updated = [...lessons];
    updated[index] = { ...updated[index], [field]: value };
    setLessons(updated);
  };

  const handleAction = async (formData: FormData) => {
    if (effectiveLessonsStatus !== "loaded") return;
    setFormError(null);
    setIsSyncing(true);

    try {
      if (initialData?.id) {
        formData.append("id", initialData.id);
      }

      if (selectedFile) {
        formData.append("image_file", selectedFile);
      } else if (!formData.get("image_url") || String(formData.get("image_url")).trim() === "") {
        formData.set("image_url", ACADEMY_LOGO_FALLBACK);
      }

      if (selectedCertFile) {
        formData.append("certificate_file", selectedCertFile);
      }

      if (selectedStudentId) {
        const cardData = new FormData();
        cardData.append("student_id", selectedStudentId);
        if (selectedCardFile) {
          cardData.append("card_file", selectedCardFile);
        } else {
          cardData.append("card_url", String(formData.get("membership_card_url") || ""));
        }
        await updateStudentMembershipCard(cardData);
      }

      formData.set("is_sia", formData.get("is_sia") === "on" ? "true" : "false");
      formData.append("lessons_json", JSON.stringify(lessons));

      const result = await upsertCourse(formData);
      if (result.success) {
        onBack();
      } else {
        console.error("Course save failed:", result.error);
        setFormError(mapActionError(result.error));
      }
    } catch (err) {
      console.error("Course save error:", err);
      setFormError("Something went wrong. Please try again.");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!initialData?.id) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const result = await deleteCourse(initialData.id);
      if (result.success) {
        setDeleteDialogOpen(false);
        onBack();
      } else {
        console.error("Course delete failed:", result.error);
        setDeleteError(mapActionError(result.error));
      }
    } catch (err) {
      console.error("Course delete error:", err);
      setDeleteError("Something went wrong. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-24 md:pb-8">
      <PageHeader
        title={isEditing ? "Edit course" : "New course"}
        description="Update the course details, files, lessons and description."
        action={
          <Button variant="ghost" size="md" onClick={onBack}>
            Back to courses
          </Button>
        }
      />

      <form action={handleAction} className="flex flex-col gap-6">
        {/* 1. Course details */}
        <Card title="Course details">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <FormField id="course-title" label="Course title">
              <Input
                id="course-title"
                name="title"
                defaultValue={initialData?.title}
                placeholder="e.g. CCTV Surveillance"
                required
              />
            </FormField>

            <FormField
              id="course-slug"
              label="URL slug"
              hint="Used in the course page address."
            >
              <Input
                id="course-slug"
                name="slug"
                defaultValue={initialData?.slug}
                placeholder="e.g. cctv-surveillance"
                required
              />
            </FormField>

            <FormField id="course-instructor" label="Instructor">
              <Input
                id="course-instructor"
                name="instructor_name"
                defaultValue={initialData?.instructor_name}
                placeholder="e.g. Hussein Alharithi"
              />
            </FormField>

            <FormField id="course-category" label="Category">
              <Select
                id="course-category"
                name="category"
                defaultValue={initialData?.category || "Security"}
              >
                <option value="Security">Security</option>
                <option value="Safety">Safety</option>
                <option value="Medical">Medical</option>
              </Select>
            </FormField>

            <FormField id="course-level" label="Level">
              <Select
                id="course-level"
                name="level"
                defaultValue={initialData?.level || "Level 2"}
              >
                <option value="Level 2">Level 2</option>
                <option value="Level 3">Level 3</option>
                <option value="Expert">Expert</option>
              </Select>
            </FormField>

            <FormField id="course-duration" label="Duration">
              <Input
                id="course-duration"
                name="duration"
                defaultValue={initialData?.duration}
                placeholder="e.g. 3 days"
              />
            </FormField>

            <FormField
              id="course-price"
              label="Price (AED)"
              hint="Leave 0 if the price is not shown."
            >
              <Input
                id="course-price"
                name="price"
                type="number"
                defaultValue={initialData?.price ?? 0}
                placeholder="0"
              />
            </FormField>

            <div className="flex items-end">
              <div className="w-full">
                <Toggle
                  id="course-is-sia"
                  name="is_sia"
                  label="SIA accredited"
                  defaultChecked={initialData?.is_sia_accredited}
                />
              </div>
            </div>
          </div>
        </Card>

        {/* 2. Images and documents */}
        <Card title="Images and documents">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <FileDrop
              id="course-image"
              label="Course image"
              urlInputName="image_url"
              urlValue={imageUrl}
              previewSrc={imagePreview}
              selectedFileName={selectedFile?.name ?? null}
              aspect="square"
              onUrlChange={(value) => {
                setImageUrl(value);
                setSelectedFile(null);
                setImagePreview(value || ACADEMY_LOGO_FALLBACK);
              }}
              onFileSelect={(file) => {
                setSelectedFile(file);
                if (file) {
                  setImagePreview(URL.createObjectURL(file));
                }
              }}
              onRemove={() => {
                setImageUrl("");
                setSelectedFile(null);
                setImagePreview(ACADEMY_LOGO_FALLBACK);
              }}
            />

            <FileDrop
              id="certificate-template"
              label="Certificate template"
              urlInputName="certificate_template_url"
              urlValue={certUrl}
              previewSrc={certPreview}
              selectedFileName={selectedCertFile?.name ?? null}
              aspect="landscape"
              onUrlChange={(value) => {
                setCertUrl(value);
                setSelectedCertFile(null);
                setCertPreview(value || ACADEMY_LOGO_FALLBACK);
              }}
              onFileSelect={(file) => {
                setSelectedCertFile(file);
                if (file) {
                  setCertPreview(URL.createObjectURL(file));
                }
              }}
              onRemove={() => {
                setCertUrl("");
                setSelectedCertFile(null);
                setCertPreview(ACADEMY_LOGO_FALLBACK);
              }}
            />

            <div className="flex flex-col gap-4">
              <FormField id="assign-student" label="Assign to student">
                <Select
                  id="assign-student"
                  value={selectedStudentId}
                  onChange={(event) => setSelectedStudentId(event.target.value)}
                >
                  <option value="">Select a student</option>
                  {students.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name} ({student.student_id})
                    </option>
                  ))}
                </Select>
              </FormField>

              <FileDrop
                id="membership-card"
                label="Membership card"
                urlInputName="membership_card_url"
                urlValue={cardUrl}
                previewSrc={cardPreview}
                selectedFileName={selectedCardFile?.name ?? null}
                aspect="landscape"
                onUrlChange={(value) => {
                  setCardUrl(value);
                  setSelectedCardFile(null);
                  setCardPreview(value || ACADEMY_LOGO_FALLBACK);
                }}
                onFileSelect={(file) => {
                  setSelectedCardFile(file);
                  if (file) {
                    setCardPreview(URL.createObjectURL(file));
                  }
                }}
                onRemove={() => {
                  setCardUrl("");
                  setSelectedCardFile(null);
                  setCardPreview(ACADEMY_LOGO_FALLBACK);
                }}
              />
            </div>
          </div>
        </Card>

        {/* 3. Lessons */}
        <Card
          title="Lessons"
          action={
            <Button
              variant="secondary"
              size="sm"
              disabled={effectiveLessonsStatus !== "loaded"}
              onClick={addLessonRow}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add lesson</span>
            </Button>
          }
        >
          <div className="flex flex-col gap-4">
            {effectiveLessonsStatus === "loading" ? (
              <p className="ba-body text-ba-text-muted">Loading lessons…</p>
            ) : null}

            {effectiveLessonsStatus === "error" ? (
              <div className="flex flex-col gap-3 rounded-ba-sm border border-ba-danger bg-ba-surface-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p role="alert" className="ba-body text-ba-danger">
                  We couldn&apos;t load the lessons. Saving is disabled so nothing is lost.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setLessonsRetryTick((count) => count + 1)}
                >
                  Try again
                </Button>
              </div>
            ) : null}

            {effectiveLessonsStatus === "loaded" && lessons.length === 0 ? (
              <p className="ba-body text-ba-text-muted rounded-ba-sm border border-ba-border bg-ba-surface-2 p-6 text-center">
                No lessons yet. Add your first lesson.
              </p>
            ) : null}

            {effectiveLessonsStatus === "loaded"
              ? lessons.map((lesson, idx) => (
                  <div
                    key={lesson.id ?? `new-${idx}`}
                    className="rounded-ba-sm border border-ba-border bg-ba-surface-2 p-4 flex flex-col gap-4"
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <FormField id={`lesson-title-${idx}`} label="Lesson title">
                        <Input
                          id={`lesson-title-${idx}`}
                          value={lesson.title}
                          onChange={(event) =>
                            handleLessonChange(idx, "title", event.target.value)
                          }
                          placeholder="e.g. Introduction"
                        />
                      </FormField>

                      <FormField
                        id={`lesson-video-${idx}`}
                        label="Video URL"
                        hint="YouTube or Vimeo link."
                      >
                        <Input
                          id={`lesson-video-${idx}`}
                          value={lesson.video_url || ""}
                          onChange={(event) =>
                            handleLessonChange(idx, "video_url", event.target.value)
                          }
                          placeholder="https://www.youtube.com/watch?v=..."
                        />
                      </FormField>

                      <FormField id={`lesson-duration-${idx}`} label="Duration">
                        <Input
                          id={`lesson-duration-${idx}`}
                          value={lesson.duration}
                          onChange={(event) =>
                            handleLessonChange(idx, "duration", event.target.value)
                          }
                          placeholder="e.g. 15 mins"
                        />
                      </FormField>

                      <div className="flex items-end gap-3">
                        <div className="flex-1">
                          <FormField
                            id={`lesson-description-${idx}`}
                            label="Description"
                          >
                            <Input
                              id={`lesson-description-${idx}`}
                              value={lesson.description || ""}
                              onChange={(event) =>
                                handleLessonChange(
                                  idx,
                                  "description",
                                  event.target.value
                                )
                              }
                              placeholder="Optional summary"
                            />
                          </FormField>
                        </div>
                        <Button
                          variant="ghost"
                          size="md"
                          aria-label="Remove lesson"
                          onClick={() => removeLessonRow(idx)}
                          className="text-ba-danger shrink-0"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))
              : null}
          </div>
        </Card>

        {/* 4. Course description */}
        <Card title="Course description">
          <FormField
            id="course-description"
            label="Course description"
            hint="Shown on the course page."
          >
            <Textarea
              id="course-description"
              name="full_content"
              defaultValue={
                typeof initialData?.full_content === "string"
                  ? initialData.full_content
                  : ""
              }
              placeholder="Describe what this course covers…"
              rows={6}
            />
          </FormField>
        </Card>

        {/* Inline error above footer */}
        {formError ? (
          <p role="alert" className="ba-body text-ba-danger">
            {formError}
          </p>
        ) : null}

        {/* Sticky footer on mobile, static on desktop */}
        <div className="sticky bottom-0 z-10 -mx-4 border-t border-ba-border bg-white p-4 md:static md:mx-0 md:rounded-ba-md md:border md:shadow-ba-sm md:p-6">
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
              <Button variant="ghost" size="md" onClick={onBack}>
                Cancel
              </Button>
              {isEditing ? (
                <Button
                  variant="danger"
                  size="md"
                  disabled={isDeleting || isSyncing}
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteDialogOpen(true);
                  }}
                >
                  Delete course
                </Button>
              ) : null}
            </div>

            <SubmitCourseButton
              lessonsStatus={effectiveLessonsStatus}
              isSyncing={isSyncing}
            />
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={deleteDialogOpen}
        title={initialData?.title ? `Delete \u201C${initialData.title}\u201D?` : "Delete course?"}
        body="This permanently removes the course and its lessons. This cannot be undone."
        cancelLabel="Cancel"
        confirmLabel="Delete course"
        loading={isDeleting}
        error={deleteError}
        onCancel={() => {
          if (!isDeleting) {
            setDeleteDialogOpen(false);
            setDeleteError(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

function SubmitCourseButton({
  lessonsStatus,
  isSyncing,
}: {
  lessonsStatus: "loading" | "loaded" | "error";
  isSyncing: boolean;
}) {
  const { pending } = useFormStatus();
  const isSaving = pending || isSyncing;
  const isDisabled = isSaving || lessonsStatus !== "loaded";

  const label =
    lessonsStatus === "loading"
      ? "Loading lessons…"
      : lessonsStatus === "error"
        ? "We couldn't load the lessons."
        : isSaving
          ? "Saving…"
          : "Save course";

  return (
    <Button
      type="submit"
      variant="primary"
      size="md"
      loading={isSaving}
      disabled={isDisabled}
    >
      {label}
    </Button>
  );
}
