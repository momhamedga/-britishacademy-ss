import { createElement, type ReactElement } from "react";
import type {
  CredentialStudentMatch,
  CredentialStudentSearchState,
} from "../../lib/credential-student-search";

export default function StudentSearchResults({
  students,
  selectedStudentId,
  selectedStudent,
  noMatchMessage,
  isSearching,
  highlightedIndex,
  error,
  onSelect,
  onChangeSelection,
  onClear,
}: CredentialStudentSearchState & {
  onSelect: (studentId: string) => void;
  onChangeSelection: () => void;
  onClear: () => void;
}): ReactElement | null {
  const children: ReactElement[] = [];

  if (selectedStudent) {
    children.push(
      createElement(
        "div",
        {
          key: "selected",
          role: "group",
          "aria-label": "Selected student",
          className: "grid min-w-0 gap-2 rounded-ba-sm border border-ba-navy-800 p-3",
        },
        createElement("span", { className: "font-medium" }, selectedStudent.name),
        createElement("span", { className: "text-sm break-all" }, `Student ID: ${selectedStudent.student_id}`),
        createElement("span", { className: "text-sm break-all" }, selectedStudent.email),
        createElement(
          "div",
          { className: "flex flex-wrap gap-2" },
          createElement(
            "button",
            { type: "button", onClick: onChangeSelection, className: "text-sm underline" },
            "Change"
          ),
          createElement(
            "button",
            { type: "button", onClick: onClear, className: "text-sm underline" },
            "Clear"
          )
        )
      )
    );
  }

  if (isSearching) {
    children.push(createElement("p", { key: "searching", role: "status", className: "text-sm" }, "Searching…"));
  }
  if (error) {
    children.push(createElement("p", { key: "error", role: "alert", className: "text-sm" }, error));
  }
  if (noMatchMessage) {
    children.push(createElement("p", { key: "no-match", role: "status", className: "text-sm" }, noMatchMessage));
  }
  if (students.length > 0) {
    children.push(
      createElement(
        "ul",
        { key: "matches", className: "grid min-w-0 gap-2", "aria-label": "Student search matches" },
        ...students.map((student: CredentialStudentMatch, index) =>
          createElement(
            "li",
            { key: student.id, className: "min-w-0" },
            createElement(
              "div",
              {
                className: `grid min-w-0 gap-2 rounded-ba-sm border p-3 ${
                  highlightedIndex === index ? "border-ba-navy-800" : "border-ba-border"
                }`,
                "aria-selected": selectedStudentId === student.id,
              },
              createElement("span", { className: "font-medium" }, student.name),
              createElement(
                "span",
                { className: "text-sm break-all" },
                `Student ID: ${student.student_id}`
              ),
              createElement("span", { className: "text-sm break-all" }, student.email),
              createElement(
                "button",
                {
                  type: "button",
                  "aria-pressed": selectedStudentId === student.id,
                  onClick: () => onSelect(student.id),
                  className: "min-h-10 rounded-ba-sm border border-ba-border px-3 text-sm",
                },
                "Use this student"
              )
            )
          )
        )
      )
    );
  }

  if (children.length === 0) return null;
  return createElement("div", { className: "grid min-w-0 gap-2" }, ...children);
}
