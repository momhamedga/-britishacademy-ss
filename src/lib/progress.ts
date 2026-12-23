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
  statusText: string | null | undefined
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

  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Computes authoritative course progress strictly from server-side lesson
 * records and the student's existing stored completions.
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
  const byTitle = new Map<string, LessonRecord>();
  for (const lesson of validLessons) {
    byId.set(lesson.id, lesson);
    byTitle.set(lesson.title, lesson);
  }

  // Canonicalize stored entries against actual DB lessons, ignoring bogus/stale keys.
  const completedSet = new Set<string>();
  for (const token of parseStoredCompletedLessons(existingStatus)) {
    const match = byId.get(token) ?? byTitle.get(token);
    if (match) {
      completedSet.add(match.title);
    }
  }

  if (options?.toggleLessonKey) {
    const target =
      byId.get(options.toggleLessonKey) ?? byTitle.get(options.toggleLessonKey);
    if (target) {
      if (completedSet.has(target.title)) {
        completedSet.delete(target.title);
      } else {
        completedSet.add(target.title);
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
