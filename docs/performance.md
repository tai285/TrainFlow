# Performance

Measured on one laptop (Windows 11, Docker Desktop, the production-built containers), with the load generator on the same machine. Treat the numbers as relative evidence, not as capacity planning: a real deployment will differ.

## 1. Load test of the read endpoints
`TRAINFLOW_PASSWORD=<demo password> node scripts/loadtest.mjs http://localhost:4001 8 20` signs in once and sends 20 concurrent connections at each endpoint for 8 seconds. It only reads.

The database held the demo data plus 200,000 extra generated participants (removed afterwards), with the trigram indexes below in place.

| Endpoint | req/s | p50 ms | p97.5 ms | p99 ms | max ms | errors |
|---|---:|---:|---:|---:|---:|---:|
| health (no database work) | 4242 | 4 | 10 | 12 | 42 | 0 |
| companies list | 659 | 29 | 40 | 44 | 73 | 0 |
| companies search | 667 | 28 | 40 | 45 | 114 | 0 |
| participants search ("tan", broad) | 160 | 121 | 160 | 170 | 192 | 0 |
| sessions list | 445 | 42 | 61 | 69 | 218 | 0 |
| dashboard | 326 | 59 | 79 | 90 | 132 | 0 |
| operations report | 578 | 33 | 44 | 47 | 85 | 0 |
| unread notifications | 801 | 23 | 37 | 45 | 61 | 0 |
| activity feed (MongoDB) | 632 | 30 | 42 | 45 | 107 | 0 |

No errors or timeouts. The slowest is the broad participant search, which has to count and sort about 10% of 200,000 rows; the dashboard comes next because it runs several queries.

## 2. Search indexes: before and after
The list screens search with "contains, ignoring case", which Postgres runs as `ILIKE '%term%'`. An ordinary btree index cannot help, so every search read the whole table. Migration `20261218123000_trigram_search_indexes` adds `pg_trgm` GIN indexes.

**Through the API** (200,000 participants, 10 connections, 6 seconds each, same machine):

| Search | Before | After |
|---|---|---|
| Specific name ("nair lt4521") | 13 req/s, p50 691 ms, p99 1187 ms | 419 req/s, p50 23 ms, p99 37 ms |
| Broad ("priya", 10% of rows match) | 14 req/s, p50 639 ms, p99 1321 ms | 28 req/s, p50 339 ms, p99 406 ms |

**In the query plan** (the same query shape on a rolled-back, generated 200,000-row table; `EXPLAIN ANALYZE`):

| Query | Before | After |
|---|---|---|
| Specific search with `ORDER BY ... LIMIT 20` | sequential scan, 218 ms | bitmap index scan, 1.8 ms |
| Broad `count(*)` | sequential scan, 207 ms | bitmap index scan, 24 ms |

Reading the result honestly:
- A specific search gets about 30 times faster end to end. A broad search is only about twice as fast through the API, because most of its time is spent returning and sorting 20,000 matches, which no index removes. Paging or requiring a longer term would be the next lever.
- Terms shorter than three characters cannot use a trigram index and still scan the table.
- The indexes cost disk space and a little write time. They are in a migration, not in `schema.prisma`, because Prisma cannot describe operator classes; the repo already manages partial and expression indexes the same way.

## 3. What was not measured
- No sustained or soak test, and no test with many writers at once. Concurrency correctness (locks, transactions) is covered by the end-to-end tests, not by this load test.
- No comparison of MongoDB against Postgres for the activity feed. The feed is in MongoDB for the read-model design reasons in [ADR-012](decisions/ADR-012-activity-feed-and-realtime.md), not because of a measured speed gain.
- The WebSocket was checked for correctness (handshake security, commit-only delivery), not for how many simultaneous connections one process holds.
