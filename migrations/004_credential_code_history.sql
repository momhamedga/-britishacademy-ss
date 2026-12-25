-- Keep a bounded audit trail whenever an admin changes a credential code.
-- Run after migrations 001, 002, and 003, before deploying code that reads history.

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS code_changed_by_role text,
  ADD COLUMN IF NOT EXISTS code_change_history jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.membership_cards
  ADD COLUMN IF NOT EXISTS code_changed_by_role text,
  ADD COLUMN IF NOT EXISTS code_change_history jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.certificates
SET code_changed_by_role = COALESCE(code_changed_by_role, code_changed_by, 'admin'),
    code_change_history = CASE
      WHEN previous_code IS NOT NULL AND code_change_history = '[]'::jsonb THEN
        jsonb_build_array(jsonb_build_object(
          'previousCode', previous_code,
          'newCode', certificate_code,
          'changedByRole', COALESCE(code_changed_by_role, code_changed_by, 'admin'),
          'changedAt', code_changed_at
        ))
      ELSE code_change_history
    END
WHERE previous_code IS NOT NULL OR code_changed_by IS NOT NULL;

UPDATE public.membership_cards
SET code_changed_by_role = COALESCE(code_changed_by_role, code_changed_by, 'admin'),
    code_change_history = CASE
      WHEN previous_code IS NOT NULL AND code_change_history = '[]'::jsonb THEN
        jsonb_build_array(jsonb_build_object(
          'previousCode', previous_code,
          'newCode', card_code,
          'changedByRole', COALESCE(code_changed_by_role, code_changed_by, 'admin'),
          'changedAt', code_changed_at
        ))
      ELSE code_change_history
    END
WHERE previous_code IS NOT NULL OR code_changed_by IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_credential_code_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  old_code text;
  new_code text;
  history jsonb;
BEGIN
  IF TG_TABLE_NAME = 'certificates' THEN
    old_code := OLD.certificate_code;
    new_code := NEW.certificate_code;
  ELSE
    old_code := OLD.card_code;
    new_code := NEW.card_code;
  END IF;

  IF old_code IS NOT DISTINCT FROM new_code THEN
    RETURN NEW;
  END IF;

  NEW.previous_code := old_code;
  NEW.code_changed_by_role := 'admin';
  NEW.code_changed_at := NOW();
  history := COALESCE(NEW.code_change_history, '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object(
      'previousCode', old_code,
      'newCode', new_code,
      'changedByRole', 'admin',
      'changedAt', NEW.code_changed_at
    ));

  SELECT COALESCE(jsonb_agg(entry ORDER BY ordinal), '[]'::jsonb)
  INTO NEW.code_change_history
  FROM jsonb_array_elements(history) WITH ORDINALITY AS item(entry, ordinal)
  WHERE ordinal > GREATEST(jsonb_array_length(history) - 10, 0);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS certificates_code_history_trigger ON public.certificates;
CREATE TRIGGER certificates_code_history_trigger
BEFORE UPDATE OF certificate_code ON public.certificates
FOR EACH ROW EXECUTE FUNCTION public.record_credential_code_history();

DROP TRIGGER IF EXISTS membership_cards_code_history_trigger ON public.membership_cards;
CREATE TRIGGER membership_cards_code_history_trigger
BEFORE UPDATE OF card_code ON public.membership_cards
FOR EACH ROW EXECUTE FUNCTION public.record_credential_code_history();
