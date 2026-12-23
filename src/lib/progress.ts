export interface LessonRecord {
  id: string;
  title: string;
}

export interface ServerProgressResult {
  completedLessons: string[];
  completedCount: number;
  totalLessons: number;
  progress: number;
  shouldIssueCertificate: boolean;
}

export function parseStoredCompletedLessons(
  statusText: string | null | undefined,
  validLessons?: LessonRecord[]
): string[] {
  if (!statusText) return [];
  const trimmed = statusText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === "string" && v.length > 0);
      }
    } catch {
      // Fall through to legacy comma-separated format.
    }
  }

  // Legacy comma-separated rows: if the full string exactly matches a known
  // lesson title (e.g. a title containing a comma), preserve it intact.
  if (validLessons?.some((lesson) => lesson.id === trimmed || lesson.title === trimmed)) {
    return [trimmed];
  }

  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Computes authoritative course progress strictly from server-side lesson
 * records (keyed by lesson.id) and the student's existing stored completions.
 * Lesson title matching is kept only as a fallback for legacy rows.
 */
export function computeServerCourseProgress(
  validLessons: LessonRecord[],
  existingStatus: string | null | undefined,
  options?: { toggleLessonKey?: string | null; reset?: boolean }
): ServerProgressResult {
  const totalLessons = validLessons.length;

  if (totalLessons === 0) {
    return {
      completedLessons: [],
      completedCount: 0,
      totalLessons: 0,
      progress: 0,
      shouldIssueCertificate: false,
    };
  }

  if (options?.reset) {
    return {
      completedLessons: [],
      completedCount: 0,
      totalLessons,
      progress: 0,
      shouldIssueCertificate: false,
    };
  }

  const byId = new Map<string, LessonRecord>();
  const byTitle = new Map<string, LessonRecord[]>();
  for (const lesson of validLessons) {
    byId.set(lesson.id, lesson);
    const list = byTitle.get(lesson.title);
    if (list) list.push(lesson);
    else byTitle.set(lesson.title, [lesson]);
  }

  // Key completions strictly by lesson.id so duplicate lesson titles are tracked independently.
  const completedSet = new Set<string>();
  for (const token of parseStoredCompletedLessons(existingStatus, validLessons)) {
    const idMatch = byId.get(token);
    if (idMatch) {
      completedSet.add(idMatch.id);
      continue;
    }

    const titleMatches = byTitle.get(token);
    if (titleMatches && titleMatches.length > 0) {
      const nextUnmatched = titleMatches.find((l) => !completedSet.has(l.id));
      if (nextUnmatched) {
        completedSet.add(nextUnmatched.id);
      }
    }
  }

  if (options?.toggleLessonKey) {
    const idMatch = byId.get(options.toggleLessonKey);
    const target =
      idMatch ?? byTitle.get(options.toggleLessonKey)?.[0];
    if (target) {
      if (completedSet.has(target.id)) {
        completedSet.delete(target.id);
      } else {
        completedSet.add(target.id);
      }
    }
  }

  const completedLessons = Array.from(completedSet);
  const completedCount = completedLessons.length;
  const progress = Math.min(Math.round((completedCount / totalLessons) * 100), 100);

  return {
    completedLessons,
    completedCount,
    totalLessons,
    progress,
    shouldIssueCertificate: totalLessons > 0 && completedCount === totalLessons,
  };
}

export interface ProgressActionDeps {
  getStudentId: () => Promise<string | null>;
  getEnrollmentStatus: (studentId: string, courseId: string) => Promise<{ status: string | null } | null>;
  getCourseLessons: (courseId: string) => Promise<LessonRecord[]>;
  saveProgress: (studentId: string, courseId: string, progress: number, statusJson: string) => Promise<void>;
  issueCertificateIfMissing: (studentId: string, courseId: string) => Promise<void>;
  revalidate?: () => void;
}

export async function executeUpdateLessonProgress(
  courseId: string,
  action: { lessonKey?: string; reset?: boolean } | undefined,
  deps: ProgressActionDeps
): Promise<
  | { success: true; progress: number; completedLessons: string[]; error?: undefined }
  | { success?: false; progress?: undefined; completedLessons?: undefined; error: string }
> {
  const studentId = await deps.getStudentId();
  if (!studentId) return { error: "UNAUTHORIZED" };

  const enrollment = await deps.getEnrollmentStatus(studentId, courseId);
  if (!enrollment) return { error: "NOT_ENROLLED" };

  const lessons = await deps.getCourseLessons(courseId);
  const result = computeServerCourseProgress(lessons, enrollment.status, {
    toggleLessonKey: action?.lessonKey ?? null,
    reset: action?.reset === true,
  });

  await deps.saveProgress(
    studentId,
    courseId,
    result.progress,
    JSON.stringify(result.completedLessons)
  );

  if (result.shouldIssueCertificate) {
    await deps.issueCertificateIfMissing(studentId, courseId);
  }

  deps.revalidate?.();

  return {
    success: true,
    progress: result.progress,
    completedLessons: result.completedLessons,
  };
}
