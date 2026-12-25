-- Add standalone holder details to certificates and membership cards.
-- Run after 001_add_certificate_card_revocation.sql and before deploying the app.

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS holder_name text,
  ADD COLUMN IF NOT EXISTS holder_institution text,
  ADD COLUMN IF NOT EXISTS trainer_name text,
  ADD COLUMN IF NOT EXISTS hours numeric,
  ADD COLUMN IF NOT EXISTS result text,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS signature_name text;

ALTER TABLE public.certificates
  ALTER COLUMN student_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'certificates_holder_identity_check'
      AND conrelid = 'public.certificates'::regclass
  ) THEN
    ALTER TABLE public.certificates
      ADD CONSTRAINT certificates_holder_identity_check
      CHECK (
        (student_id IS NOT NULL AND NULLIF(BTRIM(holder_name), '') IS NULL)
        OR (student_id IS NULL AND NULLIF(BTRIM(holder_name), '') IS NOT NULL)
      );
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.credential_code_registry (
  credential_code text PRIMARY KEY,
  credential_type text NOT NULL CHECK (credential_type IN ('certificate', 'membership-card')),
  credential_id text NOT NULL
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.certificates cert
    INNER JOIN public.membership_cards card
      ON card.card_code = cert.certificate_code
  ) THEN
    RAISE EXCEPTION
      'Migration 002 stopped: a credential code is present in both certificates and membership_cards. Assign a distinct code before retrying.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (
      SELECT certificate_code AS credential_code, 'certificate' AS credential_type, id::text AS credential_id
      FROM public.certificates
      WHERE certificate_code IS NOT NULL
      UNION ALL
      SELECT card_code, 'membership-card', id::text
      FROM public.membership_cards
      WHERE card_code IS NOT NULL
    ) source
    INNER JOIN public.credential_code_registry registry USING (credential_code)
    WHERE (registry.credential_type, registry.credential_id)
      IS DISTINCT FROM (source.credential_type, source.credential_id)
  ) THEN
    RAISE EXCEPTION
      'Migration 002 stopped: the credential code registry contains a conflicting record. Reconcile it before retrying.';
  END IF;
END;
$$;

INSERT INTO public.credential_code_registry (credential_code, credential_type, credential_id)
SELECT certificate_code, 'certificate', id::text
FROM public.certificates
WHERE certificate_code IS NOT NULL
UNION ALL
SELECT card_code, 'membership-card', id::text
FROM public.membership_cards
WHERE card_code IS NOT NULL
ON CONFLICT (credential_code) DO UPDATE
SET credential_type = EXCLUDED.credential_type,
    credential_id = EXCLUDED.credential_id
WHERE public.credential_code_registry.credential_type = EXCLUDED.credential_type
  AND public.credential_code_registry.credential_id = EXCLUDED.credential_id;

CREATE OR REPLACE FUNCTION public.maintain_credential_code_registry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  credential_kind text;
  previous_code text;
  next_code text;
  credential_key text;
BEGIN
  credential_kind := CASE TG_TABLE_NAME
    WHEN 'certificates' THEN 'certificate'
    ELSE 'membership-card'
  END;

  IF TG_OP <> 'INSERT' THEN
    IF TG_TABLE_NAME = 'certificates' THEN
      previous_code := OLD.certificate_code;
    ELSE
      previous_code := OLD.card_code;
    END IF;
    credential_key := OLD.id::text;

    IF TG_OP = 'UPDATE' THEN
      IF TG_TABLE_NAME = 'certificates' THEN
        next_code := NEW.certificate_code;
      ELSE
        next_code := NEW.card_code;
      END IF;
      IF previous_code IS NOT DISTINCT FROM next_code THEN
        RETURN NEW;
      END IF;
    END IF;

    DELETE FROM public.credential_code_registry
    WHERE credential_code = previous_code
      AND credential_type = credential_kind
      AND credential_id = credential_key;

    INSERT INTO public.credential_code_registry (credential_code, credential_type, credential_id)
    SELECT certificate_code, 'certificate', id::text
    FROM public.certificates
    WHERE certificate_code = previous_code
    UNION ALL
    SELECT card_code, 'membership-card', id::text
    FROM public.membership_cards
    WHERE card_code = previous_code
    LIMIT 1
    ON CONFLICT (credential_code) DO NOTHING;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME = 'certificates' THEN
    next_code := NEW.certificate_code;
  ELSE
    next_code := NEW.card_code;
  END IF;
  credential_key := NEW.id::text;

  INSERT INTO public.credential_code_registry (credential_code, credential_type, credential_id)
  VALUES (next_code, credential_kind, credential_key)
  ON CONFLICT (credential_code) DO NOTHING;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credential code is already in use'
      USING ERRCODE = '23505', CONSTRAINT = 'credential_code_registry_pkey';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'certificates_code_registry_trigger'
      AND tgrelid = 'public.certificates'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER certificates_code_registry_trigger
      AFTER INSERT OR UPDATE OR DELETE ON public.certificates
      FOR EACH ROW EXECUTE FUNCTION public.maintain_credential_code_registry();
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'membership_cards_code_registry_trigger'
      AND tgrelid = 'public.membership_cards'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER membership_cards_code_registry_trigger
      AFTER INSERT OR UPDATE OR DELETE ON public.membership_cards
      FOR EACH ROW EXECUTE FUNCTION public.maintain_credential_code_registry();
  END IF;
END;
$$;

ALTER TABLE public.membership_cards
  ADD COLUMN IF NOT EXISTS holder_name text,
  ADD COLUMN IF NOT EXISTS holder_institution text,
  ADD COLUMN IF NOT EXISTS member_since date,
  ADD COLUMN IF NOT EXISTS photo_url text;

ALTER TABLE public.membership_cards
  ALTER COLUMN student_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'membership_cards_holder_identity_check'
      AND conrelid = 'public.membership_cards'::regclass
  ) THEN
    ALTER TABLE public.membership_cards
      ADD CONSTRAINT membership_cards_holder_identity_check
      CHECK (
        (student_id IS NOT NULL AND NULLIF(BTRIM(holder_name), '') IS NULL)
        OR (student_id IS NULL AND NULLIF(BTRIM(holder_name), '') IS NOT NULL)
      );
  END IF;
END;
$$;
