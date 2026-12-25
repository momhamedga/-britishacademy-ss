"use client";

import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { Check, ChevronDown } from "lucide-react";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

interface ParsedOption {
  value: string;
  label: string;
  disabled: boolean;
}

function parseOptions(children: ReactNode): ParsedOption[] {
  const options: ParsedOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === "option") {
      const el = child as ReactElement<{
        value?: string | number;
        disabled?: boolean;
        children?: ReactNode;
      }>;
      const label =
        typeof el.props.children === "string" || typeof el.props.children === "number"
          ? String(el.props.children)
          : Children.toArray(el.props.children).map(String).join("");
      const value =
        el.props.value !== undefined ? String(el.props.value) : label;
      options.push({
        value,
        label,
        disabled: Boolean(el.props.disabled),
      });
    }
  });
  return options;
}

const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    hasError = false,
    className = "",
    children,
    id,
    name,
    value,
    defaultValue,
    disabled = false,
    required,
    onChange,
    "aria-label": ariaLabel,
    "aria-describedby": ariaDescribedBy,
  },
  forwardedRef
) {
  const generatedId = useId();
  const triggerId = id ?? `ba-select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const options = useMemo(() => parseOptions(children), [children]);
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() => {
    if (defaultValue !== undefined) return String(defaultValue);
    return options[0]?.value ?? "";
  });
  const currentValue = isControlled ? String(value) : internalValue;

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const selectedIndex = options.findIndex((opt) => opt.value === currentValue);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  const setTriggerRef = (node: HTMLButtonElement | null) => {
    triggerRef.current = node;
    if (typeof forwardedRef === "function") {
      forwardedRef(node);
    } else if (forwardedRef) {
      forwardedRef.current = node;
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  useEffect(() => {
    return () => {
      if (typeTimerRef.current !== null) {
        window.clearTimeout(typeTimerRef.current);
      }
    };
  }, []);

  const commitValue = (nextValue: string) => {
    if (!isControlled) {
      setInternalValue(nextValue);
    }
    if (onChange) {
      const syntheticEvent = {
        target: { value: nextValue, name: name ?? "", id: triggerId },
        currentTarget: { value: nextValue, name: name ?? "", id: triggerId },
      } as unknown as ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  const findNextEnabled = (start: number, step: 1 | -1): number => {
    if (options.length === 0) return -1;
    let idx = start;
    for (let count = 0; count < options.length; count += 1) {
      idx = (idx + step + options.length) % options.length;
      if (!options[idx].disabled) return idx;
    }
    return -1;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : findNextEnabled(-1, 1));
      } else {
        setHighlightedIndex((prev) => findNextEnabled(prev, 1));
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : findNextEnabled(0, -1));
      } else {
        setHighlightedIndex((prev) => findNextEnabled(prev, -1));
      }
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlightedIndex(findNextEnabled(-1, 1));
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlightedIndex(findNextEnabled(0, -1));
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : findNextEnabled(-1, 1));
      } else if (highlightedIndex >= 0 && options[highlightedIndex] && !options[highlightedIndex].disabled) {
        commitValue(options[highlightedIndex].value);
      }
      return;
    }

    // Type-ahead search
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeBufferRef.current += event.key.toLowerCase();
      if (typeTimerRef.current !== null) window.clearTimeout(typeTimerRef.current);
      typeTimerRef.current = window.setTimeout(() => {
        typeBufferRef.current = "";
        typeTimerRef.current = null;
      }, 500);

      const matchIndex = options.findIndex(
        (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(typeBufferRef.current)
      );
      if (matchIndex >= 0) {
        setHighlightedIndex(matchIndex);
        if (!open) {
          commitValue(options[matchIndex].value);
        }
      }
    }
  };

  const activeOptionId =
    open && highlightedIndex >= 0 && options[highlightedIndex]
      ? `${listboxId}-opt-${highlightedIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      {name ? (
        <input type="hidden" name={name} value={currentValue} required={required} />
      ) : null}
      <button
        ref={setTriggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={hasError || undefined}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : findNextEnabled(-1, 1));
            }
            return next;
          });
        }}
        onKeyDown={handleKeyDown}
        className={[
          "flex h-10 w-full items-center justify-between gap-2 rounded-ba-sm border bg-white px-3 text-left text-sm leading-5 text-ba-text cursor-pointer",
          "font-sans focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ba-focus focus-visible:border-ba-navy-800",
          "disabled:opacity-60 disabled:cursor-not-allowed",
          hasError ? "border-ba-danger" : "border-ba-border hover:border-ba-border-strong",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <span className="truncate">{selectedOption?.label ?? "Select an option"}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ba-text-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={triggerId}
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-60 overflow-auto rounded-ba-sm border border-ba-border bg-white p-1 shadow-ba-md"
        >
          {options.map((option, index) => {
            const isSelected = option.value === currentValue;
            const isHighlighted = index === highlightedIndex;
            return (
              <li
                key={`${option.value}-${index}`}
                id={`${listboxId}-opt-${index}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                onMouseEnter={() => {
                  if (!option.disabled) setHighlightedIndex(index);
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  if (!option.disabled) commitValue(option.value);
                }}
                className={[
                  "flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-ba-sm px-3 py-2 text-sm font-sans",
                  option.disabled ? "cursor-not-allowed opacity-50" : "",
                  isSelected
                    ? "bg-ba-gold-200 font-medium text-ba-navy-900"
                    : isHighlighted
                      ? "bg-ba-surface-2 text-ba-text"
                      : "text-ba-text hover:bg-ba-surface-2",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span className="truncate">{option.label}</span>
                {isSelected ? (
                  <Check className="h-4 w-4 shrink-0 text-ba-navy-900" aria-hidden="true" />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
});

export default Select;
