\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.certificates'::regclass
      AND conname = 'certificates_holder_identity_check'
  ) THEN
    RAISE EXCEPTION 'Missing certificates_holder_identity_check; apply migration 002 first';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.membership_cards'::regclass
      AND conname = 'membership_cards_holder_identity_check'
  ) THEN
    RAISE EXCEPTION 'Missing membership_cards_holder_identity_check; apply migration 002 first';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.certificates'::regclass
      AND conname = 'certificates_hours_check'
  ) THEN
    RAISE EXCEPTION 'Missing certificates_hours_check; apply migration 003 first';
  END IF;
END;
$$;

CREATE TEMP TABLE credential_certificate_probe
  (LIKE public.certificates INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
CREATE TEMP TABLE credential_membership_card_probe
  (LIKE public.membership_cards INCLUDING DEFAULTS INCLUDING CONSTRAINTS);

DO $$
DECLARE
  column_name text;
  target_table regclass;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'pg_temp.credential_certificate_probe'::regclass,
    'pg_temp.credential_membership_card_probe'::regclass
  ] LOOP
    FOR column_name IN
      SELECT attname
      FROM pg_attribute
      WHERE attrelid = target_table AND attnum > 0 AND NOT attisdropped AND attnotnull
    LOOP
      EXECUTE format('ALTER TABLE %s ALTER COLUMN %I DROP NOT NULL', target_table, column_name);
    END LOOP;
  END LOOP;
END;
$$;

INSERT INTO credential_certificate_probe (student_id, holder_name, hours)
VALUES (NULL, 'Standalone certificate holder', 12);
INSERT INTO credential_certificate_probe (student_id, holder_name, hours)
VALUES ('00000000-0000-0000-0000-000000000001', NULL, 12);
INSERT INTO credential_membership_card_probe (student_id, holder_name)
VALUES (NULL, 'Standalone card holder');
INSERT INTO credential_membership_card_probe (student_id, holder_name)
VALUES ('00000000-0000-0000-0000-000000000001', NULL);

DO $$
BEGIN
  BEGIN
    INSERT INTO credential_certificate_probe (student_id, holder_name, hours)
    VALUES ('00000000-0000-0000-0000-000000000001', 'Both holders', 12);
    RAISE EXCEPTION 'Certificate constraint accepted both holder fields';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: certificate rejects both holder fields';
  END;

  BEGIN
    INSERT INTO credential_certificate_probe (student_id, holder_name, hours)
    VALUES (NULL, NULL, 12);
    RAISE EXCEPTION 'Certificate constraint accepted neither holder field';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: certificate rejects neither holder field';
  END;

  BEGIN
    INSERT INTO credential_membership_card_probe (student_id, holder_name)
    VALUES ('00000000-0000-0000-0000-000000000001', 'Both holders');
    RAISE EXCEPTION 'Membership-card constraint accepted both holder fields';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: membership card rejects both holder fields';
  END;

  BEGIN
    INSERT INTO credential_membership_card_probe (student_id, holder_name)
    VALUES (NULL, NULL);
    RAISE EXCEPTION 'Membership-card constraint accepted neither holder field';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: membership card rejects neither holder field';
  END;

  BEGIN
    INSERT INTO credential_certificate_probe (student_id, holder_name, hours)
    VALUES (NULL, 'Out-of-range hours', 1001);
    RAISE EXCEPTION 'Certificate hours constraint accepted 1001';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: certificate rejects hours above 1000';
  END;
END;
$$;

SELECT 'PASS: standalone and student holder rows accepted on both credential tables' AS result;
