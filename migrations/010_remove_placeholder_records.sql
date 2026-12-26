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
