# Refactoring Report — Usage Metering & Quota Service

Branch: `refactor/solid-clean-architecture` (local only; based on `origin/main` @ `929ca28`).
Scope: architecture and code-quality refactoring with **no behavior change**.
Everything in this document describes what was actually done and measured; anything not executed is listed in [§12](#12-checks-not-executed-and-limitations).

---

## 1. Summary

| Area | Before | After |
|---|---|---|
| Quota decision | Inline in a 241-line `consumeUsage`, testable only through HTTP + a real database | Pure `evaluateQuota()` in `quota.policy.ts`, 21 DB-free unit tests |
| `usage.service.ts` | 534 lines: workflow, queries, mapping, errors, date helpers, SQL | 144 lines: only the `consumeUsage` workflow |
| Account row lock | Copy-pasted in 4 services | One `lockAccount(tx, id)` that documents the global lock order |
| Unique-violation detection | 2 identical cause-chain scans | One `isUniqueViolation(error, constraint)` |
| `client/src/App.tsx` | 982 lines, ~15 components | `app/App.tsx` (119 lines) + 6 feature folders + shared components, hooks and utils |
| Duplicated test helpers | Concurrency helpers copied in 2 suites; `UsageDecision` declared 3× | Shared in `test/helpers/` |
| Tests | 97 integration tests | 97 integration (unchanged) + 21 unit = **118** |

**Unchanged by design:** public API, response bodies, status codes, database schema (no migration), transaction boundary, lock order, idempotency behavior, rule order, BigInt handling, security behavior.

The refactoring is intentionally modest. It extracts where a concrete benefit was identified (testability of the quota rule, one home for the lock-order invariant, a readable workflow, a navigable frontend) and stops there.

---

## 2. Original architecture (as audited)

A modular monolith: Fastify + Drizzle ORM + PostgreSQL, a Vite/React client served as static files.

```
HTTP ─► Fastify route (zod validation, error → status mapping)
          └─► service function (business logic + SQL together)
                └─► db / db.transaction (Drizzle, pg Pool)
```

* Modules `accounts`, `plans`, `users`, `usage`: each is `routes → schema → service`.
* Modules never import each other; no circular imports were found.
* Authentication is a `preHandler` (`plugins/api-key-auth.ts`) that hashes the `X-API-Key` header (SHA-256) and resolves the account.

### 2.1 Design problems identified

| # | Finding | Where (original) | Principles |
|---|---|---|---|
| F1 | God function: user lookup, idempotency ×2, 4 locks, usage rows, plan load, rule chain, counter update, history insert in one callback | `usage.service.ts:103–344` (241 lines) | SRP, DIP |
| F2 | Quota rule not testable without a database | `usage.service.ts:248–285` | SRP, testability |
| F3 | `getAccountUsage` / `getUserUsage` near-duplicates | `usage.service.ts:346–453` | DRY |
| F4 | Account `FOR UPDATE` lock copied 4×; unique-violation scan copied 2× | `usage.service.ts:160`, `plan.service.ts:141`, `user.service.ts:121`, `account.service.ts:95`; `plan.service.ts:30`, `user.service.ts:46` | DRY; a system invariant had no single home |
| F5 | Similarly named errors with **different** HTTP bodies (not duplicates) | `PlanNotAccessibleError` in `plan.service.ts` vs `user.service.ts` | — (kept separate, see §7) |
| F6 | 982-line module with ~15 components, session storage logic, formatters | `client/src/App.tsx` | SRP, cohesion |
| F7 | Test helpers copied across files | `test/*.integration.test.ts` | DRY |

Reviewed and deliberately **left alone**: `db/schema.ts` (cohesive; `plans` ↔ `accounts` reference each other, so splitting forces circular imports), `config.ts`, `app.ts`, the `*.schema.ts` files, `client/src/api.ts`, workflows and Dockerfile.

---

## 3. Before and after directory trees

### 3.1 Backend

```
BEFORE                                   AFTER
src/                                     src/
├─ db/                                   ├─ db/
│  ├─ index.ts                           │  ├─ index.ts
│  ├─ schema.ts                          │  ├─ schema.ts            (unchanged)
│  ├─ migrate.ts  seed.ts                │  ├─ migrate.ts  seed.ts
│  │                                     │  ├─ transaction.ts   NEW lockAccount + DbTransaction
│  │                                     │  └─ errors.ts        NEW isUniqueViolation
└─ modules/usage/                        └─ modules/usage/
   ├─ usage.routes.ts                       ├─ usage.routes.ts      (imports re-pointed)
   ├─ usage.schema.ts                       ├─ usage.schema.ts
   └─ usage.service.ts  (534 lines)         ├─ usage.service.ts     consumeUsage workflow (144)
                                            ├─ quota.policy.ts      NEW pure decision (107)
                                            ├─ usage.repository.ts  NEW tx-scoped SQL (247)
                                            ├─ usage-query.service.ts NEW read endpoints (165)
                                            ├─ usage.mapper.ts      NEW DTO mapping (110)
                                            ├─ usage-month.ts       NEW UTC month helpers (17)
                                            └─ usage.errors.ts      NEW two domain errors (17)
```

### 3.2 Frontend

```
BEFORE                    AFTER
client/src/               client/src/
├─ App.tsx (982)          ├─ main.tsx  api.ts  types.ts  styles.css
├─ api.ts                 ├─ app/         App.tsx (119)  AppShell.tsx
├─ types.ts               ├─ hooks/       useSession  useRecentUsers  useToast
├─ styles.css             ├─ utils/       format  quota  errors
└─ main.tsx               ├─ components/  HistoryTable  RecentUserInput
                          │  └─ common/   Field  PageHeader  Modal  Toast  Feedback
                          └─ features/
                             ├─ onboarding/  Onboarding  ApiKeyModal
                             ├─ dashboard/   DashboardPage  MetricCard
                             ├─ users/       UsersPage
                             ├─ plans/       PlansPage  PlanCard  PlanFormModal
                             ├─ playground/  PlaygroundPage  DecisionCard
                             └─ history/     HistoryPage
```

### 3.3 Tests

```
test/                                    test/
├─ *.integration.test.ts (15 files)      ├─ *.integration.test.ts (same 15 files, same names)
└─ e2e/                                  ├─ helpers/  concurrency.ts  types.ts   NEW
                                         ├─ unit/     quota.policy.test.ts       NEW
                                         └─ e2e/
```

---

## 4. Files created, modified, moved, removed

51 files changed vs `origin/main` before the three docs were added (`2421 insertions, 1664 deletions`).

**Created (backend):** `src/db/transaction.ts`, `src/db/errors.ts`, `src/modules/usage/{quota.policy,usage.repository,usage-query.service,usage.mapper,usage-month,usage.errors}.ts`
**Created (tests):** `test/unit/quota.policy.test.ts`, `test/helpers/{concurrency,types}.ts`
**Created (frontend):** 26 files under `client/src/{app,hooks,utils,components,features}/`
**Created (docs):** this report, `docs/REFACTORING_INTERVIEW_GUIDE.md`, `docs/PROJECT_KNOWLEDGE_TRANSFER.md`
**Modified:** `package.json` (+`test:unit`), `.github/workflows/ci.yml` (+1 unit-test step), `src/modules/{accounts,plans,users}/*.service.ts`, `src/modules/usage/{usage.service,usage.routes}.ts`, `test/{plan-concurrency,quota-edge-cases,usage}.integration.test.ts`, `client/src/{main.tsx,types.ts,styles.css}`
**Moved/removed:** `client/src/App.tsx` is removed; its content now lives under `app/`, `features/`, `components/`, `hooks/`, `utils/` (bodies moved verbatim, see §6).
**Not touched:** `src/db/schema.ts`, migrations, `drizzle/`, `openapi/`, `Dockerfile`, `docker-compose.yml`, `deploy.yml`, `scripts/`, `load-tests/`, `README.md`.

### 4.1 Line counts (before → after)

| File | Before | After |
|---|---:|---:|
| `src/modules/usage/usage.service.ts` | 534 | 144 |
| `client/src/App.tsx` | 982 | removed (`app/App.tsx` = 119; largest feature file = 118) |
| `src/modules/plans/plan.service.ts` | 192 | 170 |
| `src/modules/users/user.service.ts` | 188 | 166 |
| `src/modules/accounts/account.service.ts` | 146 | 142 |
| `test/plan-concurrency.integration.test.ts` | 657 | 603 |
| `test/quota-edge-cases.integration.test.ts` | 687 | 633 |
| `test/usage.integration.test.ts` | 418 | 407 |
| `client/src/styles.css` | 418 | 441 (+23 comment lines only) |

**Honest note:** total lines went *up*. The usage module went from 705 lines (service+routes+schema) to 980 across 9 files, mostly because of explanatory comments on invariants and module boundaries; the frontend went from 982 to 1177 lines across 26 files because of imports and file headers. Line count was not a goal; the largest function/file shrank and responsibilities are separated.

---

## 5. Responsibilities of each extracted module

| Module | Responsibility | Knows about |
|---|---|---|
| `quota.policy.ts` | Decide accept/reject from limits + counters; compute after-counters; clamp remaining | Nothing (pure, BigInt only) |
| `usage.service.ts` | The consume **workflow** and the transaction; replay vs. conflict | policy, repository, mapper, `lockAccount` |
| `usage.repository.ts` | Transaction-scoped queries for the workflow (no business rules) | Drizzle schema, `DbTransaction` |
| `usage-query.service.ts` | Read-only endpoints (account usage, user usage, history) | `db`, mapper |
| `usage.mapper.ts` | BigInt→string DTOs; `DecisionSnapshot` type | policy types |
| `usage-month.ts` | UTC month start / month resolution | — |
| `usage.errors.ts` | `UsageUserNotFoundError`, `IdempotencyConflictError` | — |
| `db/transaction.ts` | `DbTransaction` type; `lockAccount` (first lock of the global order) | Drizzle schema |
| `db/errors.ts` | PostgreSQL unique-violation detection by constraint name | — |
| `app/App.tsx` | Shared session/toast/recent-users wiring and the page switch | hooks, pages |
| `hooks/*` | `useSession` (sessionStorage session), `useRecentUsers`, `useToast` | `sessionStorage` |
| `features/*` | One folder per page with its subcomponents | `api`, shared components |
| `components/common/*` | Presentational primitives used by several features | — |

---

## 6. What was verified to be a pure move

The frontend split was generated mechanically from the original line ranges (component bodies copied verbatim, `export` added, imports computed). Deliberate edits, each guarded in the generator so it would fail if its target text was absent:

1. `establishSession` lost its unused `_preferredPlan` parameter, so `Onboarding`'s `onCreated(apiKey, plan)` became `onCreated(apiKey)`.
2. The duplicated `percent` calculation became `usagePercent()` and the duplicated tone ternary became `quotaTone()` (`utils/quota.ts`). Formula and thresholds are identical (≥100 danger, ≥80 warning).
3. Removed unused imports `useMemo`, `ApiError`, `BarChart3`.
4. `Page` type moved to `types.ts`; session/recent-users/toast state moved into hooks with the same storage keys (`quota-console-session`, `quota-console-users:<accountId>`) and the same updater-based persistence.

Evidence: production CSS bundle hash is identical before and after (`index-D7-I03UP.css`, so styling and the cascade are unchanged); the Playwright E2E (which exercises sessionStorage and the recent-user selector) passes before and after; `tsc` is clean even with `--noUnusedLocals --noUnusedParameters`.

---

## 7. SOLID and other principles — applied where they fit

| Principle | Where applied | Where deliberately **not** applied |
|---|---|---|
| **SRP** | `usage.service.ts` now only orchestrates; SQL in the repository; rule in the policy; DTOs in the mapper; `App.tsx` split by feature | `schema.ts` kept whole (one cohesive responsibility: the data model) |
| **OCP** | The four quota rules are a fixed, ordered chain in one function; adding a fifth rule touches only `firstViolatedRule` and its tests | No rule-strategy classes (YAGNI for 4 fixed rules) |
| **LSP** | Not applicable: no inheritance or class hierarchies were introduced | — |
| **ISP** | Repository functions are narrow and take only what they need; `lockAccount` returns only account fields | No interface types invented for functions |
| **DIP** | Business rule (`quota.policy`) depends on nothing; `lockAccount`/repository receive the caller's `tx` explicitly rather than reaching for global `db` | No injection container; no repository interface — see §9 |
| **DRY** | `lockAccount`, `isUniqueViolation`, `formatUsageSummary`, shared test helpers, `usagePercent`/`quotaTone` | Test fixtures left duplicated (§11) |
| **KISS / YAGNI** | Functional modules, no classes, no generic repositories | Other modules' services not split (they are small and cohesive) |
| **Explicit dependencies** | Every repository function takes `tx` first | — |

### Domain errors were *not* merged

`PlanNotAccessibleError` exists in both `plan.service.ts` and `user.service.ts`. They are different classes with different HTTP bodies:

| Class | Route | Response |
|---|---|---|
| `PlanNotAccessibleError` (plans) | `plan.routes.ts` | 404 `{"error":"Plan not found"}` |
| `PlanNotAccessibleError` (users) | `user.routes.ts` | 404 `{"error":"Not found"}` (generic) |
| `AccountPlanNotAccessibleError` | `account.routes.ts` | 404 `{"error":"Plan not found"}` |
| `UsageUserNotFoundError` | `usage.routes.ts` | 404 `{"error":"User not found"}` |

Merging by name would have changed response bodies, which are part of the API contract. Only the two usage errors were moved (to `usage.errors.ts`) with the same names and messages.

---

## 8. Design decisions, alternatives, trade-offs

| Decision | Alternatives considered | Why this one | Trade-off |
|---|---|---|---|
| Pure `evaluateQuota` function | Class/strategy per rule; leave inline | Smallest thing that makes the rule testable without a DB; order stays visible in one function | One more file; callers map the result |
| Repository = plain functions taking `tx` | Generic `Repository<T>`; interface + injection; leave inline | Gives the workflow a readable shape without a pass-through layer; `tx` as an argument makes accidental use of the wrong connection impossible | Lock order is now spread over calls; mitigated by a header comment in the service/`transaction.ts` and by the concurrency tests |
| No unit test with a fake repository | Introduce a repository interface to enable it | Would add an abstraction used only by tests | The workflow itself is covered only by integration tests (they are strong: concurrency, rollback, idempotency) |
| `lockAccount` returns the row; callers keep their own not-found error | Throw inside the helper | Preserves each caller's message/mapping | Slight repetition of `if (!account) throw …` |
| Shared concurrency test helper uses `performance.now()` | `Date.now()` (the plan-concurrency original) | The rollover test mocks global `Date`; a frozen `Date.now()` would hang the deadline loop | Differs from one original copy (intentionally) |
| Frontend: feature folders + 3 hooks | Context for session; React Query; Redux | State is shared by only 1–2 levels of props; no new dependency allowed | Some prop passing remains (`apiKey`, `knownUsers`, `notify`) |
| CSS: comments only | Split into several files | 441 lines; media queries must come last and several rules depend on order — a split risks the cascade | One file remains |
| `schema.ts` kept whole | Split per table/domain | `plans`↔`accounts` mutual FKs would force circular imports; `drizzle.config.ts` pins the path | 243-line file |

---

## 9. Quota consumption: updated request lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant R as usage.routes
    participant A as authenticateApiKey
    participant S as usage.service (consumeUsage)
    participant P as quota.policy
    participant Q as usage.repository / db/transaction
    participant DB as PostgreSQL

    C->>R: POST /usage/consume (X-API-Key)
    R->>A: preHandler: SHA-256(key) → account
    A-->>R: authenticatedAccount
    R->>R: zod validate body (400 on failure)
    R->>S: consumeUsage(accountId, input)
    Note over S: monthStart = current UTC month (computed BEFORE the tx)
    S->>DB: BEGIN
    S->>Q: findUserByExternalId (no lock)
    alt user missing
        S-->>R: UsageUserNotFoundError → 404
    end
    S->>Q: findDecision (fast-path replay)
    alt decision exists
        S-->>R: replay (same user+units) or IdempotencyConflictError → 409
    end
    S->>Q: lockAccount (1) account FOR UPDATE
    S->>Q: lockUser (2) user FOR UPDATE
    S->>Q: ensureMonthlyUsageRows (ON CONFLICT DO NOTHING)
    S->>Q: lockMonthlyUsage (3) account usage, (4) user usage FOR UPDATE
    S->>Q: findDecision again (a concurrent duplicate may have committed)
    S->>Q: findPlanRecord ×2 (plans that apply under the locks)
    S->>P: evaluateQuota(limits, counters)
    P-->>S: rejection | null + after-counters
    opt accepted
        S->>Q: setMonthlyUsage (both counters)
    end
    S->>Q: insertDecision (snapshot + plan limits)
    S->>DB: COMMIT (or ROLLBACK on any error)
    S-->>R: formatDecision → 200
```

### 9.1 Lock order invariant

```
Account  →  User  →  Account monthly usage  →  User monthly usage
```

`consumeUsage`, `changeAccountPlan`, `changeUserPlan` and `updatePlan` all begin with `lockAccount`. Whoever gets the account lock first decides whether old or new plan limits apply; a consume that queued behind a plan change sees the new limits.

### 9.2 Rule order (contract)

1. account max units per request
2. user max units per request
3. account monthly allowance
4. user monthly allowance

Comparisons are strict (`>`), so landing exactly on a limit is accepted; rejected requests never change counters.

---

## 10. Test results — before and after

All integration tests ran against a **disposable** PostgreSQL 16 container (`127.0.0.1:55432`, database `quota_edge_test_refactor`) with `DATABASE_URL` supplied through the process environment. A probe confirmed the server database before running. The user's own `.env` and containers were never used.

### 10.1 Baseline (commit `90631a5` code, before changes) vs final

| Suite | Baseline | Final |
|---|---:|---:|
| accounts | 2 | 2 |
| account-rate-limit | 3 | 3 |
| auth | 7 | 7 |
| openapi | 6 | 6 |
| static-security | 4 | 4 |
| users | 7 | 7 |
| user-plan | 8 | 8 |
| plans | 10 | 10 |
| account-plan | 8 | 8 |
| usage | 10 | 10 |
| plan-concurrency | 10 | 10 |
| quota-edge-cases (incl. transaction rollback) | 5 | 5 |
| usage-read | 10 | 10 |
| active-plans | 6 | 6 |
| updated-at | 1 | 1 |
| **Integration total** | **97 pass / 0 fail** | **97 pass / 0 fail** |
| **Unit (`test:unit`, new)** | — | **21 pass / 0 fail** |
| **Grand total** | 97 | **118** |

Additional checks after the high-risk usage change: the `usage`, `plan-concurrency` and `quota-edge-cases` suites were re-run 3 more times (25/25 each) to look for flakiness.

### 10.2 Other checks (final state)

| Check | Result |
|---|---|
| Backend `tsc --noEmit` | pass |
| Client `tsc` (app + node configs) and strict `--noUnusedLocals --noUnusedParameters` | pass |
| `npm run build` (server + client) | pass; CSS hash identical to baseline |
| Playwright E2E (`npm run test:e2e`) — baseline (run by the project owner) | 1 passed (15.2 s) |
| Playwright E2E — after frontend refactor / final | 1 passed (13.5 s / 13.1 s) |
| Docker image build (`fts-refactor-smoke:local`) | pass |
| Isolated container smoke test (port 3300, disposable DB) | pass: accept, exact replay, 409 conflict, per-request rejection without counter change, history total, 401 without key, `/docs` 200, SPA 200 |
| k6 `smoke` | PASS, 0 technical failures, final usage 10/10/10 |
| k6 `concurrency` | PASS, 5 accepted / 15 rejected, final usage 50/50/50 |
| k6 `idempotency` | PASS, 20 accepted, final usage 7/7/7 |

### 10.3 Unit tests added (`test/unit/quota.policy.test.ts`)

Rule order (each rule wins only when earlier ones pass), strict-inequality boundaries for all four limits (equal accepted, +1 rejected), rejected requests never change counters, remaining clamped at zero after a plan reduction, zero limits, and BigInt precision beyond `Number.MAX_SAFE_INTEGER`.

---

## 11. Remaining technical debt

1. **Integration-test fixtures are still duplicated** (`createTestAccount`/`createTestUser`, the `after()` cleanup blocks, 9 differently shaped `CreatedAccount` declarations). They differ in real ways (`??=` vs `=`, rate-limit configuration, FK-safe deletion order), so a naive merge risks weakening isolation. Only the concurrency helpers and `UsageDecision` were shared.
2. **The consume workflow has no DB-free test.** The repository takes a Drizzle transaction directly (deliberate, §8); orchestration is covered only by integration tests.
3. **Routes repeat the 401 guard** (11×) and try/catch error mapping. Kept on purpose (approved scope).
4. **Two `PlanNotAccessibleError` classes** with the same name remain (different semantics, §7). Renaming one would be a clarity-only follow-up.
5. **Frontend:** no unit/component tests (Vitest would be a new dependency); the E2E is one long workflow; the load/loading/error pattern is still repeated in four pages; `useRecentUsers.rememberUser` still writes `sessionStorage` inside a React state updater (kept to preserve exact state semantics); `UsersPage` effect dependency lists are not exhaustive (kept).
6. **No ESLint configured**, and `noUnusedLocals` is off in the client tsconfig (it was verified clean by command, not enforced).
7. **Concurrency tests count lock waiters database-wide** (`pg_stat_activity`), so those suites must not run in parallel against one database (CI runs them sequentially).
8. **`scripts/concurrency-check.ts`** hardcodes `http://127.0.0.1:3000` and leaves data behind; not run.
9. **Observations outside scope (not changed):** `api_keys.last_used_at` is defined in the schema but never written; `authenticateApiKey` joins the plan on every request; `docker-compose.yml` defaults the Postgres password; the GHCR image name is hardcoded in three files; GitHub Actions are pinned by tag, not SHA; `docs/FINAL_AUDIT_REPORT.md` cites line ranges of files that have since changed (it is a point-in-time document).
10. **Line endings:** the working copy is CRLF while some new files are LF; Git normalizes this (`autocrlf`), warnings appear on commit.

---

## 12. Checks not executed and limitations

* **`npm run test:concurrency-manual`** — not run. It targets the hardcoded dev URL `127.0.0.1:3000` (the owner's non-disposable environment).
* **k6 `load` and `stress` scenarios** — not run; only the three correctness scenarios were requested and executed.
* **GitHub Actions** — workflows were not executed. The new CI step (`npm run test:unit`) is verified locally only.
* **`docker compose` full stack** — not used; the built image was run on its own against the disposable database.
* **Lint** — not configured, so not run.
* The E2E baseline was executed by the project owner (the tooling denied launching it the first time); the post-refactor runs were executed here.
* Scores below are qualitative engineering judgments, not measurements.

---

## 13. Invariants confirmation

| Guarantee | Status | Evidence |
|---|---|---|
| Public endpoints, methods, bodies, status codes | Unchanged | route handlers untouched except import paths; openapi + all suites pass |
| Database schema / migrations | Unchanged | `schema.ts`, `drizzle/` not modified; no migration generated |
| Single transaction, atomic counters + decision, rollback | Preserved | `quota-edge-cases` rollback test passes; counters/history absent after injected failure and retry succeeds |
| Lock order account→user→account usage→user usage | Preserved | same sequential calls; `plan-concurrency` suite (10) + k6 concurrency |
| Idempotency (pre- and post-lock lookup, replay, 409, original snapshot) | Preserved | usage / quota-edge-cases / k6 idempotency |
| Rule order, equality boundaries, no increment on rejection, clamping | Preserved | 21 unit tests + usage suites |
| UTC month, BigInt precision | Preserved | month computed once before the transaction; BigInt serialized as strings; unit tests beyond 2^53 |
| Security (API-key hashing, auth, tenant isolation, rate limit, trusted proxy) | Unchanged | files untouched; auth, tenant-isolation, rate-limit, static-security suites pass |
| UI behavior, styling, sessionStorage keys, RecentUserInput | Preserved | CSS hash identical; E2E passes; keys unchanged |

---

## 14. Quality assessment (qualitative, evidence-based; /10)

| Dimension | Before | After | Evidence |
|---|---:|---:|---|
| SOLID | 5 | 8 | SRP: 241-line function → workflow + policy + repository; DIP: rule independent of infrastructure; no forced patterns. Not higher: services still import `db` directly; no interfaces by design. |
| Readability | 6 | 8 | `consumeUsage` reads as numbered steps with invariant comments; largest frontend file 118 lines. Dense one-line JSX in pages was moved verbatim, not reformatted. |
| Maintainability | 6 | 8 | One home for lock order and unique-violation; feature folders. Duplicated test fixtures remain. |
| Testability | 4 | 8 | 0 DB-free tests → 21 for the rule; concurrency helpers shared. Workflow still needs a DB. |
| Modularity | 6 | 8 | Usage module has clear boundaries; frontend features isolated. |
| Cohesion | 5 | 8 | Each new file has one reason to change. |
| Coupling | 6 | 7 | Policy has no dependencies; repository depends only on schema/`tx`; modules still share `db` directly. |
| Security | 8 | 8 | Unchanged by design; existing tests pass. API-key `last_used_at` unused. |
| Transactional correctness | 9 | 9 | Preserved and re-proven by rollback/concurrency/idempotency tests; not improved because it was already strong. |
| Frontend organization | 3 | 8 | 982-line file → 26 cohesive files; no new dependencies; E2E + identical CSS hash. No unit tests. |
| **Overall architecture** | 6 | 8 | A pragmatic, defensible modular monolith; remaining debt is listed rather than hidden. |

No dimension is rated 10: debt items in §11 remain, and several improvements (fixtures, DB-free workflow tests) were consciously deferred.
