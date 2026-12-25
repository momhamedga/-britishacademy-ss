# Database migration order

Run migrations in numeric order against the existing production schema, before deploying application code that depends on them:

1. Run `001_add_certificate_card_revocation.sql`.
2. Run `002_standalone_credential_holders.sql`.

`002_standalone_credential_holders.sql` assumes the existing production schema and the tables and columns added by migration 001. It also backfills a shared code registry and adds triggers to prevent certificate and membership codes from colliding. Both migrations must be applied before deploying the corresponding application code.

Before applying migration 001, run this pre-flight query:

```sql
SELECT certificate_code, count(*)
FROM public.certificates
GROUP BY 1
HAVING count(*) > 1;
```

The query must return no rows. If it returns duplicates, resolve them before migration: creation of the unique certificate-code index will fail and later statements will not be applied.

Migration 001 assumes the existing production `public.students`, `public.courses`, `public.student_courses`, and `public.certificates` schema. Migration 002 assumes that same existing schema plus migration 001. Both are additive and do not rename or drop existing tables or columns.
