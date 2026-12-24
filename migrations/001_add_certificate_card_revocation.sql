-- Additive migration for certificates, membership cards, and shared rate limits.
-- Safe to run repeatedly.

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS course_name text,
  ADD COLUMN IF NOT EXISTS certificate_url text,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_reason text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

ALTER TABLE public.certificates
  ALTER COLUMN course_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS certificates_certificate_code_uidx
  ON public.certificates (certificate_code);

CREATE TABLE IF NOT EXISTS public.membership_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  card_code text NOT NULL,
  card_url text,
  validity_end date,
  issued_at timestamptz NOT NULL DEFAULT NOW(),
  revoked_at timestamptz,
  revoked_reason text,
  updated_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS membership_cards_card_code_uidx
  ON public.membership_cards (card_code);

CREATE INDEX IF NOT EXISTS membership_cards_student_idx
  ON public.membership_cards (student_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  bucket_key text PRIMARY KEY,
  bucket_count integer NOT NULL DEFAULT 0,
  reset_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limit_buckets_reset_idx
  ON public.rate_limit_buckets (reset_at);
