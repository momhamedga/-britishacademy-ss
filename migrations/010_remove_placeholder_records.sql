-- Qualify previous_code inside public.maintain_credential_code_registry() so
-- DELETE triggers on public.certificates and public.membership_cards do not
-- collide with the previous_code column added in migration 003.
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
    WHERE credential_code = maintain_credential_code_registry.previous_code
      AND credential_type = credential_kind
      AND credential_id = credential_key;

    INSERT INTO public.credential_code_registry (credential_code, credential_type, credential_id)
    SELECT certificate_code, 'certificate', id::text
    FROM public.certificates
    WHERE certificate_code = maintain_credential_code_registry.previous_code
    UNION ALL
    SELECT card_code, 'membership-card', id::text
    FROM public.membership_cards
    WHERE card_code = maintain_credential_code_registry.previous_code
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

-- Remove placeholder, demo, and gate-review records so /verify never confirms them.
-- Strictly scoped to the listed test identifiers; never touches real student records.

DELETE FROM public.certificates
WHERE upper(certificate_code) IN ('DEMO-CERT-001', 'DEMO-CERT-002', 'DEMO-CERT-003')
   OR holder_name IN ('Gate Review Student', 'Preview Test Person', 'jimmmy1998')
   OR student_id IN (
     SELECT id FROM public.students
     WHERE lower(email) IN ('gate.review.2026@example.invalid', 'test.student1@test.invalid')
        OR upper(student_id) = 'TEST-STU-001'
        OR name LIKE '[DEMO]%'
        OR name IN ('Gate Review Student', 'Preview Test Person', 'jimmmy1998')
   );

DELETE FROM public.membership_cards
WHERE upper(card_code) IN ('DEMO-CARD-001', 'BA-CARD-BUYWBTC4X3FDALH6BPZYY55D')
   OR holder_name IN ('Gate Review Student', 'Preview Test Person', 'jimmmy1998')
   OR student_id IN (
     SELECT id FROM public.students
     WHERE lower(email) IN ('gate.review.2026@example.invalid', 'test.student1@test.invalid')
        OR upper(student_id) = 'TEST-STU-001'
        OR name LIKE '[DEMO]%'
        OR name IN ('Gate Review Student', 'Preview Test Person', 'jimmmy1998')
   );

DELETE FROM public.student_courses
WHERE student_id IN (
  SELECT id FROM public.students
  WHERE lower(email) IN ('gate.review.2026@example.invalid', 'test.student1@test.invalid')
     OR upper(student_id) = 'TEST-STU-001'
     OR name LIKE '[DEMO]%'
     OR name IN ('Gate Review Student', 'Preview Test Person', 'jimmmy1998')
);

DELETE FROM public.students
WHERE lower(email) IN ('gate.review.2026@example.invalid', 'test.student1@test.invalid')
   OR upper(student_id) = 'TEST-STU-001'
   OR name LIKE '[DEMO]%'
   OR name IN ('Gate Review Student', 'Preview Test Person', 'jimmmy1998');
