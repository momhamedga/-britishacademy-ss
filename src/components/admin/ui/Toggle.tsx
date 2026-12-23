"use client";

export interface ToggleProps {
  id: string;
  name: string;
  label: string;
  description?: string;
  defaultChecked?: boolean;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
}

export default function Toggle({
  id,
  name,
  label,
  description,
  defaultChecked,
  checked,
  onChange,
}: ToggleProps) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-10 items-center justify-between gap-4 rounded-ba-sm border border-ba-border bg-white px-4 py-3 cursor-pointer hover:border-ba-border-strong"
    >
      <div className="flex flex-col gap-1 min-w-0">
        <span className="ba-label text-ba-text">{label}</span>
        {description ? (
          <span className="ba-body text-ba-text-muted">{description}</span>
        ) : null}
      </div>
      <div className="relative inline-flex items-center shrink-0">
        <input
          id={id}
          name={name}
          type="checkbox"
          defaultChecked={defaultChecked}
          checked={checked}
          onChange={(event) => onChange?.(event.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="h-6 w-11 rounded-full bg-ba-border-strong transition-colors peer-checked:bg-ba-navy-800 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ba-focus"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-1 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-5"
        />
      </div>
    </label>
  );
}
