-- 005: Trigram GIN indexes for fast credential student search.
-- Additive only. Requires pg_trgm (supported on Neon Postgres).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS students_lower_name_trgm_idx
  ON public.students USING gin (lower(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS students_lower_email_trgm_idx
  ON public.students USING gin (lower(email) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS students_lower_student_id_trgm_idx
  ON public.students USING gin (lower(student_id) gin_trgm_ops);
