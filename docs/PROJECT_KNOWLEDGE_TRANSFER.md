# Project Knowledge Transfer — Usage Metering & Quota Service

Describes the architecture **as implemented on branch `refactor/solid-clean-architecture`**. This file did not exist before the refactoring; it was created from the code as it stands. For the reasoning behind the structure see `REFACTORING_REPORT.md`; for interview preparation see `REFACTORING_INTERVIEW_GUIDE.md`.

## 1. What the service does

A multi-tenant API that meters usage and enforces quotas on two levels. Each **account** (tenant) has an ACCOUNT plan; each **user** inside an account has a USER plan. A consume request is accepted only if it fits **both** quotas. Decisions (accepted and rejected) are stored with the limits that produced them, and retries with the same `requestId` are idempotent.

Stack: Node ≥ 20, TypeScript, Fastify 5, Drizzle ORM, PostgreSQL 16, zod, a Vite + React client served as static files from `dist/public`.

## 2. Public API (unchanged by the refactoring)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | liveness |
| GET | `/docs` | none | Swagger UI over `openapi/openapi.json` |
| POST | `/accounts` | none (rate limited) | create account on the predefined **Starter** plan, returns the API key once |
| GET | `/me` | `X-API-Key` | authenticated account and its current plan |
| PATCH | `/account/plan` | key | change the account plan (ACCOUNT-scoped plans only) |
| POST / GET | `/plans` | key | create a custom plan / list global + own plans |
| PATCH | `/plans/:planId` | key | edit an own custom plan (predefined plans are read-only → 403) |
| POST | `/users` | key | create a user on the predefined **Basic** plan |
| PATCH | `/users/:externalUserId/plan` | key | change a user plan (USER-scoped plans only) |
| POST | `/usage/consume` | key | the quota decision (idempotent by `requestId`) |
| GET | `/usage/account` | key | account usage for a UTC month |
| GET | `/usage/users/:externalUserId` | key | user usage for a UTC month |
| GET | `/usage/history` | key | paginated decision history (filters: user, status, month) |

Errors are small JSON bodies (`{"error": "..."}`); 401 missing/invalid key, 400 validation, 404 not found, 409 duplicate or idempotency conflict, 403 predefined plan edit, 429 account-creation rate limit, 500 internal.

## 3. Backend layout

```
src/
├─ server.ts            process entry (dotenv, listen)
├─ app.ts               buildApp(): rate limit, OpenAPI, routes, static client
├─ config.ts            env parsing (rate limit, trusted proxies)
├─ plugins/
│  ├─ api-key-auth.ts   preHandler: SHA-256 of X-API-Key → account (+ current plan)
│  └─ openapi.ts        Swagger UI over the static spec
├─ db/
│  ├─ index.ts          pg Pool + Drizzle (needs DATABASE_URL; DB_POOL_MAX)
│  ├─ schema.ts         the whole data model (kept in one file)
│  ├─ transaction.ts    DbTransaction type, lockAccount() — first lock of the global order
│  ├─ errors.ts         isUniqueViolation(error, constraintName)
│  ├─ migrate.ts  seed.ts
└─ modules/
   ├─ accounts/  plans/  users/     routes → schema → service
   └─ usage/
      ├─ usage.routes.ts            HTTP, auth guard, error → status mapping
      ├─ usage.schema.ts            zod request schemas
      ├─ usage.service.ts           consumeUsage workflow (the single transaction)
      ├─ quota.policy.ts            PURE decision: evaluateQuota(), remaining()
      ├─ usage.repository.ts        tx-scoped SQL used by the workflow
      ├─ usage-query.service.ts     read endpoints (no locks, no writes)
      ├─ usage.mapper.ts            BigInt → string DTOs, DecisionSnapshot
      ├─ usage-month.ts             UTC month helpers
      └─ usage.errors.ts            UsageUserNotFoundError, IdempotencyConflictError
```

Build output: `tsc` compiles `src/` to `dist/` (`dist/server.js`, `dist/db/migrate.js`, `dist/db/seed.js` — the Docker `CMD` depends on these three paths).

## 4. Data model (`src/db/schema.ts`)

`plans` (predefined: `owner_account_id IS NULL`; custom: owned by an account; unique name+scope per owner), `accounts`, `api_keys` (stores only the SHA-256 hash), `users` (`unique(account_id, external_user_id)`), `account_monthly_usage` and `user_monthly_usage` (PK = owner + `month_start`, `used_units >= 0`), `usage_requests` (decision history with plan-limit snapshots; `unique(account_id, request_id)`; FK `(account_id, user_id) → users`).

Seeded plans: Starter (ACCOUNT, 10,000/month, 100/request), Pro (ACCOUNT, 100,000 / 1,000), Basic (USER, 1,000 / 20), Premium (USER, 10,000 / 200). All quantities are `bigint`.

## 5. The consume workflow (`consumeUsage`)

One `db.transaction`; in order:

1. Resolve the user (no lock); 404 if missing.
2. Look up an existing decision for `(account, requestId)`; replay if input matches, else 409.
3. Lock in the **global order**: account → user → account monthly usage → user monthly usage (creating the monthly rows first with `ON CONFLICT DO NOTHING`).
4. Look up the decision **again** (a concurrent duplicate may have committed while waiting).
5. Load the account's and user's current plans (under the locks).
6. `evaluateQuota` (pure): account max/request → user max/request → account monthly → user monthly; strict `>`, so equality is accepted.
7. If accepted, update both counters; always insert the decision with plan-limit snapshots.
8. Commit; any failure rolls back counters and history together.

`monthStart` (UTC) is computed once **before** the transaction starts.

**Invariants to preserve:** one transaction; the lock order above (plan changes and custom-plan edits also start with `lockAccount`); sequential awaits inside the transaction (no `Promise.all`); rule order; no counter change on rejection; BigInt end-to-end (strings in JSON); remaining is clamped at 0.

## 6. Frontend layout (`client/src`)

```
main.tsx  api.ts  types.ts  styles.css (section-commented; media queries must stay last)
app/        App.tsx (shared session/toast/recent-users wiring, page switch)   AppShell.tsx
hooks/      useSession   useRecentUsers   useToast
utils/      format   quota (usagePercent, quotaTone)   errors
components/ HistoryTable   RecentUserInput   common/{Field,PageHeader,Modal,Toast,Feedback}
features/   onboarding  dashboard  users  plans  playground  history
```

Browser state: the API key is stored in `sessionStorage` under `quota-console-session`; recent user ids per account under `quota-console-users:<accountId>` (max 8). Those key names are persisted state, so don't rename them. All HTTP goes through `api.ts` (adds `x-api-key`, maps statuses to friendly messages).

## 7. Configuration (environment)

`DATABASE_URL` (required), `DB_POOL_MAX` (default 10), `PORT` (default 3000), `ACCOUNT_CREATION_RATE_LIMIT_MAX` (default 3) and `ACCOUNT_CREATION_RATE_LIMIT_WINDOW_MS` (default 900000), `TRUSTED_PROXY_IPS` (comma-separated IPs/CIDRs; empty = do not trust `X-Forwarded-For`), `POSTGRES_*` and `API_IMAGE` for Docker Compose. `dotenv/config` loads `.env` but never overrides variables already set in the process environment.

## 8. Commands

| Command | What it does |
|---|---|
| `npm run dev` / `npm run dev:client` | API with watch / Vite dev server |
| `npm run build` | `tsc` (server) + client `tsc` + `vite build` |
| `npm run db:migrate` / `db:seed` | apply migrations / seed predefined plans |
| `npm run test:unit` | pure unit tests (no database) |
| `npm run test:<suite>` | integration suite (needs a database; see below) |
| `npm run test:e2e` | Playwright; starts its own throwaway Postgres container |
| `npm run test:concurrency-manual` | **manual** script, hardcoded to `http://127.0.0.1:3000` and needs `API_KEY`; do not point it at a shared environment |

Integration suites: `accounts, account-rate-limit, auth, openapi, static-security, users, user-plan, plans, account-plan, usage, plan-concurrency, quota-edge-cases, usage-read, active-plans, updated-at`. `static-security` requires a prior `npm run build` (`dist/public/index.html`). `quota-edge-cases` refuses to run unless `QUOTA_EDGE_TEST_DATABASE=1` **and** the database name starts with `quota_edge_test` (it injects a failing trigger). The two concurrency suites count lock waiters database-wide, so run suites sequentially against one database.

## 9. CI and deployment (unchanged)

`.github/workflows/ci.yml`: build + `test:unit` + every integration suite against a service Postgres, a separate Playwright job, then an image publish to GHCR on push. `deploy.yml` + `scripts/deploy-api.sh` deploy a validated `sha-<40 hex>` image tag through AWS SSM with automatic rollback. The Dockerfile has three stages and copies only `src/` for the server build, so reorganizing inside `src/` is safe as long as `src/server.ts`, `src/db/migrate.ts`, `src/db/seed.ts` and `src/db/schema.ts` (pinned by `drizzle.config.ts`) keep their paths.

## 10. Where to start when changing things

* New quota rule → `quota.policy.ts` (add the rule to `firstViolatedRule` in the right order) + `test/unit/quota.policy.test.ts`; check `usage.mapper.ts` if a new rejection value must be serialized, and the enums in `schema.ts`.
* New operation that affects quota → begin its transaction with `lockAccount`, and add a case to `plan-concurrency`.
* New unique-constraint handling → `isUniqueViolation(error, "<constraint name>")`.
* New page → a folder under `client/src/features/`; shared UI goes in `components/common/`.

## 11. Known gaps

See `REFACTORING_REPORT.md` §11 (technical debt) and §12 (checks not executed).
