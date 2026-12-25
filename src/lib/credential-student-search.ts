export interface CredentialStudentMatch {
  id: string;
  student_id: string;
  name: string;
  email: string;
}

export interface CredentialStudentSearchState {
  query: string;
  students: CredentialStudentMatch[];
  selectedStudentId: string;
  selectedStudent: CredentialStudentMatch | null;
  noMatchMessage: string;
  isSearching: boolean;
  highlightedIndex: number;
  error: string;
}

export function clearCredentialStudentSearch(): CredentialStudentSearchState {
  return {
    query: "",
    students: [],
    selectedStudentId: "",
    selectedStudent: null,
    noMatchMessage: "",
    isSearching: false,
    highlightedIndex: -1,
    error: "",
  };
}

export function resolveCredentialStudentSearch(
  query: string,
  students: CredentialStudentMatch[]
): CredentialStudentSearchState {
  const selectedStudent = students.length === 1 ? students[0] : null;
  return {
    query,
    students,
    selectedStudentId: selectedStudent?.id ?? "",
    selectedStudent,
    noMatchMessage: students.length === 0 ? `No student matches "${query}"` : "",
    isSearching: false,
    highlightedIndex: -1,
    error: "",
  };
}

export interface CredentialStudentSearchScheduler {
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(timer: number): void;
}

export type CredentialStudentSearchExecutor = (
  query: string,
  signal: AbortSignal
) => Promise<CredentialStudentMatch[]>;

export const CREDENTIAL_STUDENT_SEARCH_TIMEOUT_MS = 15_000;

const browserSearchScheduler: CredentialStudentSearchScheduler = {
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (timer) => window.clearTimeout(timer),
};

export class CredentialStudentSearchController {
  private timer: number | null = null;
  private activeRequest: {
    controller: AbortController;
    timeout: number;
  } | null = null;
  private requestId = 0;
  private state = clearCredentialStudentSearch();
  private readonly search: CredentialStudentSearchExecutor;
  private readonly onStateChange: (state: CredentialStudentSearchState) => void;
  private readonly onStudentChange: (studentId: string) => void;
  private readonly scheduler: CredentialStudentSearchScheduler;

  constructor(
    search: CredentialStudentSearchExecutor,
    onStateChange: (state: CredentialStudentSearchState) => void,
    onStudentChange: (studentId: string) => void,
    scheduler: CredentialStudentSearchScheduler = browserSearchScheduler
  ) {
    this.search = search;
    this.onStateChange = onStateChange;
    this.onStudentChange = onStudentChange;
    this.scheduler = scheduler;
  }

  update(query: string): void {
    this.requestId += 1;
    const requestId = this.requestId;
    this.clearTimer();
    this.cancelActiveRequest();
    this.setState({ ...clearCredentialStudentSearch(), query });
    this.onStudentChange("");

    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 2) return;

    this.timer = this.scheduler.setTimeout(() => {
      this.timer = null;
      if (requestId !== this.requestId) return;
      this.setState({ ...this.state, isSearching: true });
      void this.runSearch(normalizedQuery, requestId);
    }, 250);
  }

  select(studentId: string): void {
    const student = this.state.students.find((match) => match.id === studentId);
    if (!student) return;
    this.setState({
      ...this.state,
      selectedStudentId: student.id,
      selectedStudent: student,
      highlightedIndex: this.state.students.indexOf(student),
    });
    this.onStudentChange(student.id);
  }

  changeSelection(): void {
    this.setState({
      ...this.state,
      selectedStudentId: "",
      selectedStudent: null,
      highlightedIndex: -1,
    });
    this.onStudentChange("");
  }

  retry(): void {
    this.update(this.state.query);
  }

  moveHighlight(direction: -1 | 1): void {
    if (this.state.students.length === 0) return;
    const count = this.state.students.length;
    const nextIndex = this.state.highlightedIndex === -1
      ? direction === 1 ? 0 : count - 1
      : (this.state.highlightedIndex + direction + count) % count;
    this.setState({ ...this.state, highlightedIndex: nextIndex });
  }

  selectHighlighted(): void {
    const student = this.state.students[this.state.highlightedIndex];
    if (student) this.select(student.id);
  }

  clear(): void {
    this.update("");
  }

  dispose(): void {
    this.requestId += 1;
    this.clearTimer();
    this.cancelActiveRequest();
  }

  private async runSearch(query: string, requestId: number): Promise<void> {
    const controller = new AbortController();
    let abortListener: (() => void) | null = null;
    const aborted = new Promise<never>((_, reject) => {
      abortListener = () => reject(new Error("Student search was aborted"));
      controller.signal.addEventListener("abort", abortListener, { once: true });
    });
    const timeout = this.scheduler.setTimeout(() => {
      if (requestId === this.requestId) controller.abort();
    }, CREDENTIAL_STUDENT_SEARCH_TIMEOUT_MS);
    this.activeRequest = { controller, timeout };

    try {
      const students = await Promise.race([
        this.search(query, controller.signal),
        aborted,
      ]);
      if (requestId !== this.requestId) return;
      const result = resolveCredentialStudentSearch(query, students);
      this.setState({ ...result, query: this.state.query });
      this.onStudentChange(result.selectedStudentId);
    } catch {
      if (requestId !== this.requestId) return;
      this.setState({
        ...clearCredentialStudentSearch(),
        query: this.state.query,
        error: "Students could not be searched. Please try again.",
      });
    } finally {
      if (abortListener) controller.signal.removeEventListener("abort", abortListener);
      if (this.activeRequest?.controller === controller) {
        this.scheduler.clearTimeout(timeout);
        this.activeRequest = null;
      }
    }
  }

  private setState(state: CredentialStudentSearchState): void {
    this.state = state;
    this.onStateChange(state);
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    this.scheduler.clearTimeout(this.timer);
    this.timer = null;
  }

  private cancelActiveRequest(): void {
    if (!this.activeRequest) return;
    const request = this.activeRequest;
    this.activeRequest = null;
    this.scheduler.clearTimeout(request.timeout);
    request.controller.abort();
  }
}

export function isCertificateIssueDisabled({
  pending,
  holderType,
  studentId,
  holderName,
  linkType,
  courseId,
  courseName,
  codeMode,
  customCode,
}: {
  pending: boolean;
  holderType: "existing-student" | "new-person";
  studentId: string;
  holderName: string;
  linkType: "course" | "name" | "none";
  courseId: string;
  courseName: string;
  codeMode: "generate" | "custom";
  customCode: string;
}): boolean {
  return pending
    || (holderType === "existing-student" ? !studentId : !holderName.trim())
    || (linkType === "course" && !courseId)
    || (linkType === "name" && !courseName.trim())
    || (codeMode === "custom" && !customCode.trim());
}
