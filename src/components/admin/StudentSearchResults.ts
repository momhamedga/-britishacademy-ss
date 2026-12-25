import {
  createElement,
  type ButtonHTMLAttributes,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { Pencil, RotateCw, UserRound, X } from "lucide-react";
import type {
  CredentialStudentMatch,
  CredentialStudentSearchState,
} from "../../lib/credential-student-search";

export interface StudentSearchActionButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
  fullWidth?: boolean;
  children?: ReactNode;
}

export default function StudentSearchResults({
  students,
  selectedStudentId,
  selectedStudent,
  noMatchMessage,
  isSearching,
  highlightedIndex,
  error,
  listboxId,
  onSelect,
  onChangeSelection,
  onClear,
  onRetry,
  ButtonComponent,
}: CredentialStudentSearchState & {
  listboxId?: string;
  onSelect: (studentId: string) => void;
  onChangeSelection: () => void;
  onClear: () => void;
  onRetry: () => void;
  ButtonComponent: ComponentType<StudentSearchActionButtonProps>;
}): ReactElement | null {
  const effectiveSelected =
    selectedStudent ??
    (selectedStudentId
      ? students.find((match) => match.id === selectedStudentId) ?? null
      : null);

  if (effectiveSelected) {
    return createElement(
      "div",
      {
        role: "group",
        "aria-label": "Selected student",
        className: "grid min-w-0 gap-2 rounded-ba-sm border border-ba-navy-800 bg-ba-surface-2 p-3",
      },
      createElement("span", { className: "ba-label text-ba-navy-900" }, "Selected student"),
      createElement("span", { className: "font-medium" }, effectiveSelected.name),
      createElement("span", { className: "text-sm break-all" }, `Student ID: ${effectiveSelected.student_id}`),
      createElement("span", { className: "text-sm break-all" }, effectiveSelected.email),
      createElement(
        "div",
        { className: "flex flex-wrap gap-2" },
        createElement(
          ButtonComponent,
          {
            type: "button",
            variant: "secondary",
            size: "sm",
            onClick: onChangeSelection,
          },
          createElement(Pencil, { className: "h-4 w-4", "aria-hidden": true }),
          "Change"
        ),
        createElement(
          ButtonComponent,
          {
            type: "button",
            variant: "ghost",
            size: "sm",
            onClick: onClear,
          },
          createElement(X, { className: "h-4 w-4", "aria-hidden": true }),
          "Clear"
        )
      )
    );
  }

  const children: ReactElement[] = [];

  if (isSearching) {
    children.push(createElement("p", { key: "searching", role: "status", className: "text-sm" }, "Searching…"));
  }
  if (error) {
    children.push(
      createElement(
        "div",
        { key: "error", className: "grid justify-items-start gap-2" },
        createElement("p", { role: "alert", className: "text-sm" }, error),
        createElement(
          ButtonComponent,
          {
            type: "button",
            variant: "secondary",
            size: "sm",
            onClick: onRetry,
          },
          createElement(RotateCw, { className: "h-4 w-4", "aria-hidden": true }),
          "Retry search"
        )
      )
    );
  }
  if (noMatchMessage) {
    children.push(createElement("p", { key: "no-match", role: "status", className: "text-sm" }, noMatchMessage));
  }
  if (students.length > 0) {
    children.push(
      createElement(
        "ul",
        {
          key: "matches",
          id: listboxId,
          role: "listbox",
          className: "grid min-w-0 gap-2",
          "aria-label": "Student search matches",
        },
        ...students.map((student: CredentialStudentMatch, index) => {
          const isHighlighted = highlightedIndex === index;
          const isSelected = selectedStudentId === student.id;
          return createElement(
            "li",
            {
              key: student.id,
              id: listboxId ? `${listboxId}-option-${index}` : undefined,
              role: "option",
              "aria-selected": isHighlighted,
              className: "min-w-0",
            },
            createElement(
              "div",
              {
                className: `flex flex-col gap-3 rounded-ba-sm border p-3 sm:flex-row sm:items-center sm:justify-between ${
                  isSelected
                    ? "border-ba-navy-800 bg-ba-gold-200"
                    : isHighlighted
                      ? "border-ba-gold-500 bg-ba-surface-2 ring-2 ring-ba-focus"
                      : "border-ba-border bg-white"
                }`,
                "data-selected": isSelected,
                "data-highlighted": isHighlighted,
              },
              createElement(
                "div",
                { className: "grid min-w-0 gap-1" },
                isHighlighted && !isSelected
                  ? createElement(
                      "span",
                      { className: "text-xs font-medium text-ba-navy-900" },
                      "Keyboard highlighted — press Enter to select"
                    )
                  : null,
                isSelected
                  ? createElement("span", { className: "text-xs font-medium text-ba-navy-900" }, "Selected")
                  : null,
                createElement("span", { className: "font-medium text-ba-text" }, student.name),
                createElement(
                  "span",
                  { className: "text-sm text-ba-text-muted break-all" },
                  `Student ID: ${student.student_id}`
                ),
                createElement("span", { className: "text-sm text-ba-text-muted break-all" }, student.email)
              ),
              createElement(
                ButtonComponent,
                {
                  type: "button",
                  variant: isSelected ? "secondary" : "primary",
                  size: "sm",
                  "aria-pressed": isSelected,
                  onClick: () => onSelect(student.id),
                },
                createElement(UserRound, { className: "h-4 w-4", "aria-hidden": true }),
                isSelected ? "Selected student" : "Use this student"
              )
            )
          );
        })
      )
    );
  }

  if (children.length === 0) return null;
  return createElement("div", { className: "grid min-w-0 gap-2" }, ...children);
}
