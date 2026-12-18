-- The list screens search with "contains, ignoring case", which Postgres runs as ILIKE '%term%'. An ordinary
-- btree index cannot help a match in the middle of a value, so every search read the whole table.
-- Trigram (pg_trgm) GIN indexes can. Measured on 200,000 generated participants (rolled-back test, see
-- docs/performance.md): a specific search went from about 218 ms to about 2 ms, a broad one from 207 ms to 24 ms.
-- Terms shorter than three characters cannot use a trigram index and still scan; that is acceptable for a search box.
--
-- Like the partial and expression indexes elsewhere in this repo, these are managed here in SQL rather than in
-- schema.prisma, which cannot describe operator classes.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX participants_full_name_trgm_idx ON "participants" USING gin ("full_name" gin_trgm_ops);
CREATE INDEX participants_email_trgm_idx ON "participants" USING gin ("email" gin_trgm_ops);
CREATE INDEX participants_reference_trgm_idx ON "participants" USING gin ("reference" gin_trgm_ops);

CREATE INDEX companies_name_trgm_idx ON "companies" USING gin ("name" gin_trgm_ops);
CREATE INDEX companies_reference_trgm_idx ON "companies" USING gin ("reference" gin_trgm_ops);
CREATE INDEX companies_registration_no_trgm_idx ON "companies" USING gin ("registration_no" gin_trgm_ops);
