---
name: db-migration
description: Change the PostgreSQL schema safely with Drizzle (edit schema, generate, review and apply a migration). Use when adding/altering tables, columns, indexes or constraints.
---

# DB migration

1. Ensure local DB is up: `npm run db:up` (Docker) and `.env` has `DATABASE_URL`.
2. Edit `src/db/schema.ts`.
3. Generate: `npm run db:generate -- --name <short_snake_case_change>`.
4. Review `drizzle/NNNN_<name>.sql`:
   - Adds NOT NULL to an existing table? Needs a default or a backfill step.
   - Drops/renames? Use expand → migrate → contract across releases.
   - New FK/filter column? Add an index.
5. Apply: `npm run db:migrate` (asks for confirmation).
6. Update repositories/tests; run `npm test`.
7. Commit schema + migration + snapshot together. Never edit an applied migration.
8. Record the change in `docs/DECISIONS.md` if it reflects a business rule.
