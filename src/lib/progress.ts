export interface LessonRecord {
  id: string;
  title: string;
}

export interface StoredCompletionEntry {
  id: string;
  title: string;
}

export interface ServerProgressResult {
  /** Resolved current lesson IDs for UI display/toggling. */
  completedLessons: string[];
  /** Authoritative { id, title } entries persisted to student_courses.status. */
  completedEntries: StoredCompletionEntry[];
  completedCount: number;
  totalLessons: number;
  progress: number;
  shouldIssueCertificate: boolean;
}

interface ParsedToken {
  id?: string;
  title?: string;
  raw?: string;
}

export function parseStoredCompletedLessons(
  statusText: string | null | undefined,
  validLessons?: LessonRecord[]
): string[] {
  return parseStoredCompletionTokens(statusText, validLessons)
    .map((token) => token.id ?? token.title ?? token.raw ?? "")
    .filter((value) => value.length > 0);
}

function parseStoredCompletionTokens(
  statusText: string | null | undefined,
  validLessons?: LessonRecord[]
): ParsedToken[] {
  if (!statusText) return [];
  const trimmed = statusText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const tokens: ParsedToken[] = [];
        for (const item of parsed) {
          if (typeof item === "string" && item.length > 0) {
            tokens.push({ raw: item });
          } else if (item && typeof item === "object") {
            const obj = item as { id?: unknown; title?: unknown };
            const id = typeof obj.id === "string" && obj.id.length > 0 ? obj.id : undefined;
            const title =
              typeof obj.title === "string" && obj.title.length > 0 ? obj.title : undefined;
            if (id || title) {
              tokens.push({ id, title });
            }
          }
        }
        return tokens;
      }
    } catch {
      // Fall through to legacy comma-separated format.
    }
  }

  // Legacy comma-separated rows: if the full string exactly matches a known
  // lesson id or title (e.g. a title containing a comma), preserve it intact.
  if (validLessons?.some((lesson) => lesson.id === trimmed || lesson.title === trimmed)) {
    return [{ raw: trimmed }];
  }

  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((raw) => ({ raw }));
}

/**
 * Computes authoritative course progress strictly from server-side lesson
 * records (keyed by lesson.id) and the student's existing stored completions.
 *
 * Stored entries use { id, title } (backward-compatible with bare IDs and
 * legacy title strings). On read, IDs are resolved first; entries whose ID no
 * longer exists in the course fall back to matching by title so course edits
 * cannot wipe student progress.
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
      completedEntries: [],
      completedCount: 0,
      totalLessons: 0,
      progress: 0,
      shouldIssueCertificate: false,
    };
  }

  if (options?.reset) {
    return {
      completedLessons: [],
      completedEntries: [],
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

  const completedSet = new Set<string>();
  const tokens = parseStoredCompletionTokens(existingStatus, validLessons);
  const unresolvedTitleCandidates: string[] = [];

  // Pass 1: resolve exact ID matches first.
  for (const token of tokens) {
    if (token.id && byId.has(token.id)) {
      completedSet.add(token.id);
      continue;
    }
    if (token.raw && byId.has(token.raw)) {
      completedSet.add(token.raw);
      continue;
    }
    const fallbackTitle = token.title ?? token.raw;
    if (fallbackTitle) {
      unresolvedTitleCandidates.push(fallbackTitle);
    }
  }

  // Pass 2: for entries whose ID no longer exists (or legacy title rows), fall back to title.
  for (const title of unresolvedTitleCandidates) {
    const titleMatches = byTitle.get(title);
    if (!titleMatches || titleMatches.length === 0) continue;
    const nextUnmatched = titleMatches.find((lesson) => !completedSet.has(lesson.id));
    if (nextUnmatched) {
      completedSet.add(nextUnmatched.id);
    }
  }

  if (options?.toggleLessonKey) {
    const idMatch = byId.get(options.toggleLessonKey);
    const target = idMatch ?? byTitle.get(options.toggleLessonKey)?.[0];
    if (target) {
      if (completedSet.has(target.id)) {
        completedSet.delete(target.id);
      } else {
        completedSet.add(target.id);
      }
    }
  }

  const completedLessons = Array.from(completedSet);
  const completedEntries: StoredCompletionEntry[] = completedLessons
    .map((id) => byId.get(id))
    .filter((lesson): lesson is LessonRecord => Boolean(lesson))
    .map((lesson) => ({ id: lesson.id, title: lesson.title }));

  const completedCount = completedLessons.length;
  const progress = Math.min(Math.round((completedCount / totalLessons) * 100), 100);

  return {
    completedLessons,
    completedEntries,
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
    JSON.stringify(result.completedEntries)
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
