-- 007: Soft-archive support for certificates and membership cards.
-- Archived rows leave the working list, stop verifying as valid, and can be restored.

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE public.membership_cards
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;
