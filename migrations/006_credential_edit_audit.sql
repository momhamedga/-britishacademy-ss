-- 006: Additive edit audit history for certificates and membership cards.
-- Stores a bounded JSONB array of { changedByRole, changedAt, changes }.

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS edit_history jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.membership_cards
  ADD COLUMN IF NOT EXISTS edit_history jsonb NOT NULL DEFAULT '[]'::jsonb;
