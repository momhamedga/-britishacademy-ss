# Database migration order

Run migrations in numeric order against the existing production schema, before deploying application code that depends on them:

```sh
npm run db:migrate
```

`scripts/migrate.mjs` applies every `migrations/*.sql` file in numeric order using `@neondatabase/serverless` and records applied files in `public.schema_migrations` so re-running is safe and idempotent.

Vercel deploys run `node scripts/migrate.mjs --if-configured && next build --webpack`, so any fresh environment with `DATABASE_URL` configured applies all pending migrations automatically during the build and fails loudly if a migration errors. `/api/health` also returns `503` with `migrations: "missing"` if required credential columns are absent.

1. Run `001_add_certificate_card_revocation.sql`.
2. Run `002_standalone_credential_holders.sql`.
3. Run `003_credential_code_audit_and_hours.sql`.
4. Run `004_credential_code_history.sql`.
5. Run `005_student_search_trgm_index.sql`.
6. Run `006_credential_edit_audit.sql`.
7. Run `007_credential_archive.sql`.
8. Run `008_students_audit_archive_and_verify_log.sql`.
9. Run `009_membership_card_programme.sql`.

`002_standalone_credential_holders.sql` assumes the existing production schema and the tables and columns added by migration 001. It also backfills a shared code registry and adds triggers to prevent certificate and membership codes from colliding. `003_credential_code_audit_and_hours.sql` adds code-change audit fields and a database hours check. `004_credential_code_history.sql` backfills the existing latest code-change record and retains up to ten subsequent changes, recording the admin role because the session has no per-person identity. All four migrations must be applied before deploying the corresponding application code.

Before applying migration 001, run this certificate-code pre-flight query:

```sql
SELECT certificate_code, count(*)
FROM public.certificates
GROUP BY 1
HAVING count(*) > 1;
```

The query must return no rows. If it returns duplicates, resolve them before migration: creation of the unique certificate-code index will fail.

After migration 001 and before migration 002, run this cross-table code pre-flight query:

```sql
SELECT certificate_code
FROM public.certificates
INTERSECT
SELECT card_code
FROM public.membership_cards;
```

It must return no rows. If it returns any, stop before migration 002 and assign one of the colliding credentials a distinct, unused code while retaining both records. Rerun the query until it returns no rows. Migration 002 repeats this check and raises a clear exception rather than silently omitting a colliding code from the registry.

Migration 001 assumes the existing production `public.students`, `public.courses`, `public.student_courses`, and `public.certificates` schema. Migrations 002 through 004 assume that same existing schema plus all preceding migrations. All migrations are additive and do not rename or drop existing tables or columns.

To run the database constraint checks against a PostgreSQL instance after applying migrations 001 through 004, run:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/credential-constraints.sql
```

In PowerShell, use `psql $env:DATABASE_URL -v ON_ERROR_STOP=1 -f tests/credential-constraints.sql`. The script clones the constrained table definitions into temporary tables and verifies standalone/student holders, both/neither rejection on both credential tables, and rejection of certificate hours above 1000. It does not insert test credentials into the source tables.
