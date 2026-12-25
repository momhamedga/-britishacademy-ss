-- Add code-change audit fields and enforce valid certificate hours.
-- Run after migrations 001 and 002, before deploying the application.

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS previous_code text,
  ADD COLUMN IF NOT EXISTS code_changed_by text,
  ADD COLUMN IF NOT EXISTS code_changed_at timestamptz;

ALTER TABLE public.membership_cards
  ADD COLUMN IF NOT EXISTS previous_code text,
  ADD COLUMN IF NOT EXISTS code_changed_by text,
  ADD COLUMN IF NOT EXISTS code_changed_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'certificates_hours_check'
      AND conrelid = 'public.certificates'::regclass
  ) THEN
    ALTER TABLE public.certificates
      ADD CONSTRAINT certificates_hours_check
      CHECK (hours IS NULL OR (hours > 0 AND hours <= 1000));
  END IF;
END;
$$;
