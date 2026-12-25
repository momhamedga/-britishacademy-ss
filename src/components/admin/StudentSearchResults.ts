import { createElement, type ReactElement } from "react";
import type { CredentialStudentMatch } from "../../lib/credential-student-search";

export default function StudentSearchResults({
  students,
  selectedStudentId,
  noMatchMessage,
  onSelect,
}: {
  students: CredentialStudentMatch[];
  selectedStudentId: string;
  noMatchMessage: string;
  onSelect: (studentId: string) => void;
}): ReactElement | null {
  if (noMatchMessage) {
    return createElement(
      "p",
      { role: "status", className: "text-sm" },
      noMatchMessage
    );
  }
  if (students.length === 0) return null;

  return createElement(
    "ul",
    { className: "grid min-w-0 gap-2", "aria-label": "Student search matches" },
    ...students.map((student) =>
      createElement(
        "li",
        { key: student.id, className: "min-w-0" },
        createElement(
          "button",
          {
            type: "button",
            "aria-pressed": selectedStudentId === student.id,
            onClick: () => onSelect(student.id),
            className: `grid w-full min-w-0 gap-1 rounded-ba-sm border p-3 text-left break-words ${
              selectedStudentId === student.id
                ? "border-ba-navy-800"
                : "border-ba-border"
            }`,
          },
          createElement("span", { className: "font-medium" }, student.name),
          createElement(
            "span",
            { className: "text-sm break-all" },
            `Student ID: ${student.student_id}`
          ),
          createElement("span", { className: "text-sm break-all" }, student.email)
        )
      )
    )
  );
}
