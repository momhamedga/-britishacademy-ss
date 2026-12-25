-- 009: Add optional programme column to membership_cards.
-- Existing cards stay NULL and fall back to "Membership Card" in the UI.

ALTER TABLE public.membership_cards
  ADD COLUMN IF NOT EXISTS programme text;
