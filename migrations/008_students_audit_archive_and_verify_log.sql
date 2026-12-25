-- 008: Admin students management fields, verification lockout, and lookup logs.
-- Additive and safe to run repeatedly.

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS institution text,
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS edit_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

CREATE INDEX IF NOT EXISTS students_archived_at_idx
  ON public.students (archived_at);

CREATE TABLE IF NOT EXISTS public.verification_lockouts (
  client_ip text PRIMARY KEY,
  wrong_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT NOW(),
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.credential_verification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_normalized text NOT NULL,
  lookup_type text NOT NULL CHECK (lookup_type IN ('all', 'certificate', 'membership-card')),
  outcome text NOT NULL CHECK (outcome IN ('valid', 'revoked', 'archived', 'not_found', 'locked_out')),
  client_ip text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS credential_verification_logs_created_idx
  ON public.credential_verification_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS credential_verification_logs_ip_idx
  ON public.credential_verification_logs (client_ip, created_at DESC);
