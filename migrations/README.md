# Database migration order

Before deploying application code that uses certificate revocation, membership-card records, or database-backed rate limits, run `001_add_certificate_card_revocation.sql` against the existing production database schema.

Before applying the migration, run this pre-flight query:

```sql
SELECT certificate_code, count(*)
FROM public.certificates
GROUP BY 1
HAVING count(*) > 1;
```

The query must return no rows. If it returns duplicates, resolve them before migration: creation of the unique certificate-code index will fail and later statements will not be applied.

This migration assumes the existing production `public.students`, `public.courses`, `public.student_courses`, and `public.certificates` schema. It is additive; it does not rename or drop existing tables or columns. The migration must run before deploying the application changes.
