"use client";

import {
  forwardRef,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
} from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function isoToUk(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2199) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function ukToIso(uk: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(uk);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatMaskedDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function emitChange(
  onChange: InputHTMLAttributes<HTMLInputElement>["onChange"],
  name: string | undefined,
  id: string | undefined,
  isoValue: string
) {
  if (!onChange) return;
  const syntheticEvent = {
    target: { value: isoValue, name: name ?? "", id: id ?? "" },
    currentTarget: { value: isoValue, name: name ?? "", id: id ?? "" },
  } as ChangeEvent<HTMLInputElement>;
  onChange(syntheticEvent);
}

export interface DateInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  hasError?: boolean;
}

const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  {
    hasError = false,
    className = "",
    value,
    defaultValue,
    onChange,
    onBlur,
    name,
    id,
    disabled = false,
    placeholder = "dd/mm/yyyy",
    ...props
  },
  ref
) {
  const isControlled = value !== undefined;
  const initialIso = String(isControlled ? value ?? "" : defaultValue ?? "");
  const [text, setText] = useState(() => isoToUk(initialIso));
  const [open, setOpen] = useState(false);

  const initialDate = useMemo(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(initialIso);
    if (m) return { year: Number(m[1]), month: Number(m[2]) - 1 };
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [initialIso]);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);

  const containerRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const popoverId = `${id ?? generatedId}-calendar`;

  useEffect(() => {
    if (!isControlled) return;
    const str = String(value ?? "");
    if (str === "") {
      setText("");
      return;
    }
    const formatted = isoToUk(str);
    if (formatted) {
      setText(formatted);
    }
  }, [isControlled, value]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selectedIso = useMemo(() => {
    const parsed = ukToIso(text);
    if (parsed) return parsed;
    return /^(\d{4})-(\d{2})-(\d{2})$/.test(String(value ?? "")) ? String(value) : "";
  }, [text, value]);

  const handleOpenToggle = () => {
    if (disabled) return;
    if (!open) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(selectedIso);
      if (m) {
        setViewYear(Number(m[1]));
        setViewMonth(Number(m[2]) - 1);
      }
    }
    setOpen((prev) => !prev);
  };

  const handleTextChange = (event: ChangeEvent<HTMLInputElement>) => {
    const formatted = formatMaskedDigits(event.target.value);
    setText(formatted);
    if (formatted === "") {
      emitChange(onChange, name, id, "");
      return;
    }
    if (formatted.length === 10) {
      const iso = ukToIso(formatted);
      emitChange(onChange, name, id, iso ?? formatted);
    }
  };

  const handleSelectDay = (day: number) => {
    const iso = toIsoDate(viewYear, viewMonth, day);
    setText(isoToUk(iso));
    emitChange(onChange, name, id, iso);
    setOpen(false);
  };

  const handleToday = () => {
    const now = new Date();
    const iso = toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setText(isoToUk(iso));
    emitChange(onChange, name, id, iso);
    setOpen(false);
  };

  const handleClear = () => {
    setText("");
    emitChange(onChange, name, id, "");
    setOpen(false);
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(viewYear, viewMonth, 1));
    // Monday-first offset (0 = Mon, 6 = Sun)
    const leadingBlanks = (firstOfMonth.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const todayIso = useMemo(() => {
    const now = new Date();
    return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  return (
    <div ref={containerRef} className="relative w-full">
      {name && <input type="hidden" name={name} value={selectedIso} />}
      <input
        ref={ref}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        onChange={handleTextChange}
        onBlur={onBlur}
        aria-invalid={hasError || undefined}
        className={[
          "h-10 w-full rounded-ba-sm bg-white border pl-3 pr-10 text-sm leading-5 text-ba-text font-sans ba-tabular",
          "placeholder:text-ba-text-faint",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ba-focus focus-visible:border-ba-navy-800",
          "disabled:opacity-60 disabled:cursor-not-allowed",
          hasError ? "border-ba-danger" : "border-ba-border hover:border-ba-border-strong",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...props}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label="Choose date"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={handleOpenToggle}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 inline-flex items-center justify-center rounded-ba-sm text-ba-text-muted hover:text-ba-navy-900 hover:bg-ba-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ba-focus disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Calendar className="h-4 w-4" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Calendar"
          className="absolute left-0 z-50 mt-1 w-64 rounded-ba-md border border-ba-border bg-white p-3 shadow-ba-md"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Previous month"
              className="h-7 w-7 inline-flex items-center justify-center rounded-ba-sm border border-ba-border text-ba-text hover:bg-ba-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ba-focus"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="text-sm font-semibold text-ba-navy-900 font-sans">
              {MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={goNextMonth}
              aria-label="Next month"
              className="h-7 w-7 inline-flex items-center justify-center rounded-ba-sm border border-ba-border text-ba-text hover:bg-ba-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ba-focus"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAYS.map((day) => (
              <span
                key={day}
                className="text-center text-xs font-medium text-ba-text-muted py-1"
              >
                {day}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((day, idx) => {
              if (day === null) {
                return <span key={`blank-${idx}`} className="h-8" />;
              }
              const cellIso = toIsoDate(viewYear, viewMonth, day);
              const isSelected = cellIso === selectedIso;
              const isToday = cellIso === todayIso;
              return (
                <button
                  key={cellIso}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  aria-label={`${day} ${MONTHS[viewMonth]} ${viewYear}`}
                  aria-pressed={isSelected}
                  className={[
                    "h-8 w-8 mx-auto inline-flex items-center justify-center rounded-ba-sm text-xs font-sans ba-tabular transition-colors",
                    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ba-focus",
                    isSelected
                      ? "bg-ba-navy-800 text-white font-semibold"
                      : isToday
                        ? "border border-ba-gold-600 text-ba-navy-900 font-semibold hover:bg-ba-gold-200"
                        : "text-ba-text hover:bg-ba-surface-2",
                  ].join(" ")}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2 border-t border-ba-border flex items-center justify-between">
            <button
              type="button"
              onClick={handleClear}
              className="text-xs font-medium text-ba-text-muted hover:text-ba-danger px-2 py-1 rounded-ba-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ba-focus"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="text-xs font-medium text-ba-navy-800 hover:bg-ba-surface-2 px-2 py-1 rounded-ba-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ba-focus"
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

export default DateInput;
