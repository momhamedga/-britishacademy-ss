"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/admin/ui/Button";

export interface VerifyFormProps {
  initialType: "all" | "certificate" | "membership-card";
  initialCode: string;
}

const VALID_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9\-_/]{2,127}$/;

export default function VerifyForm({ initialType, initialCode }: VerifyFormProps) {
  const router = useRouter();
  const [lookupType, setLookupType] = useState<"all" | "certificate" | "membership-card">(initialType);
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError("Enter a certificate or membership card number.");
      inputRef.current?.focus();
      return;
    }
    if (!VALID_CODE_RE.test(trimmed)) {
      setError("Enter a valid certificate or membership card number.");
      inputRef.current?.focus();
      return;
    }
    setError(null);
    const params = new URLSearchParams({ type: lookupType, code: trimmed });
    router.push(`/verify?${params.toString()}`);
  };

  return (
    <form method="GET" action="/verify" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-2 ba-label text-ba-text">Credential type</legend>
        {([
          { value: "all", label: "Any credential" },
          { value: "certificate", label: "Certificate" },
          { value: "membership-card", label: "Membership card" },
        ] as const).map((option) => {
          const checked = lookupType === option.value;
          return (
            <label
              key={option.value}
              className={[
                "inline-flex h-10 items-center gap-2 rounded-ba-sm border px-3 text-sm font-sans cursor-pointer transition-colors",
                "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ba-focus",
                checked
                  ? "border-ba-navy-800 bg-ba-gold-200 font-medium text-ba-navy-900"
                  : "border-ba-border bg-white text-ba-text hover:border-ba-border-strong",
              ].join(" ")}
            >
              <input
                type="radio"
                name="type"
                value={option.value}
                checked={checked}
                onChange={() => setLookupType(option.value)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={[
                  "h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors",
                  checked ? "border-ba-navy-800 bg-white" : "border-ba-border-strong bg-white",
                ].join(" ")}
              >
                {checked && <span className="h-2 w-2 rounded-full bg-ba-navy-800" />}
              </span>
              <span>{option.label}</span>
            </label>
          );
        })}
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor="verify-code" className="ba-label text-ba-text">
          Credential code
        </label>
        <input
          ref={inputRef}
          id="verify-code"
          name="code"
          type="text"
          maxLength={128}
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            if (error) setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "verify-code-error" : undefined}
          placeholder="e.g. BA-CERT-XXXX"
          className={[
            "h-10 rounded-ba-sm border bg-white px-3 text-sm font-sans text-ba-text placeholder:text-ba-text-faint",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ba-focus focus-visible:border-ba-navy-800",
            error ? "border-ba-danger" : "border-ba-border hover:border-ba-border-strong",
          ].join(" ")}
        />
        {error && (
          <p id="verify-code-error" role="alert" className="text-xs text-ba-danger">
            {error}
          </p>
        )}
      </div>

      <Button type="submit" variant="primary" size="md" fullWidth>
        Verify code
      </Button>
    </form>
  );
}
