# Refactoring Interview Guide

دليل التحضير للنقاش التقني — شرح بالعربية، وإجابات إنجليزية مهنية جاهزة.

> **تنبيه مهم / Important:** The *original* project had a single large `usage.service.ts` and a single `App.tsx`. The structure described as "after" exists only on branch `refactor/solid-clean-architecture`. Never present the refactored layout as the original design, and do not claim decisions that were not made. What was **really** decided is in `docs/REFACTORING_REPORT.md`.
>
> لا تقل في المقابلة إن المشروع الأصلي كان مبنياً بهذه الطريقة. كان ملفاً كبيراً واحداً، وأنا أعدت تنظيمه وأثبتّ أن السلوك لم يتغير.

## Contents

1. [The 60-second story](#1-the-60-second-story)
2. [Key changes (10-point cards)](#2-key-changes)
3. [Code tracing exercises](#3-code-tracing-exercises)
4. [Reviewer questions and answers (24)](#4-reviewer-questions-and-answers)
5. [Things to be honest about](#5-things-to-be-honest-about)
6. [Cheat sheet: where is everything?](#6-cheat-sheet-where-is-everything)

---

## 1. The 60-second story

**بالعربي:** الخدمة تحسب استهلاك الوحدات وتطبّق حدّين: حدّ الحساب وحدّ المستخدم. المشكلة كانت أن أهم دالة (`consumeUsage`) طولها 241 سطراً وتجمع كل شيء: قفل الصفوف، idempotency، SQL، وقاعدة القرار نفسها. فصلت القاعدة في دالة نقية يمكن اختبارها بدون قاعدة بيانات، وفصلت الـ SQL في ملف صغير، وأبقيت الـ transaction وترتيب الأقفال كما هي بالضبط. كذلك قسّمت `App.tsx` (982 سطراً) إلى features. والدليل أن السلوك ثابت: 97 اختباراً قديماً نجحوا بدون أي تعديل في الـ assertions، + 21 اختبار unit جديد، + E2E و k6.

**English (say this):**

> "The service enforces two quotas per request, account and user. The core function, `consumeUsage`, was 241 lines mixing locking, idempotency, SQL and the decision rule. I extracted the rule into a pure function I can unit test without a database, moved the SQL into transaction-scoped functions, and kept the transaction boundary and lock order exactly as they were. I also split a 982-line React file into feature folders. I proved behavior was unchanged by keeping all 97 existing integration tests untouched and passing, adding 21 unit tests, and re-running the E2E and k6 correctness scenarios. I deliberately did not add classes, interfaces or a DI container, because the codebase is functional and they wouldn't have paid for themselves."

---

## 2. Key changes

Each card answers the ten questions: (1) problem, (2) why it is a design problem, (3) principle, (4) what changed, (5) why this approach, (6) alternatives, (7) trade-offs, (8) how correctness was preserved, (9) where in the code, (10) how to explain it.

### Change A — Pure quota policy

**1. Original problem.** The quota decision (four rules, strict comparisons, clamping) lived inline in `consumeUsage` (`usage.service.ts:248–285` in the original).

**Original code:**

```ts
let rejectionScope: QuotaScope | null = null;
let rejectionRule: RejectionRule | null = null;

if (requestedUnits > accountPlan.maxUnitsPerRequest) {
  rejectionScope = "ACCOUNT";
  rejectionRule = "MAX_UNITS_PER_REQUEST";
} else if (requestedUnits > userPlan.maxUnitsPerRequest) {
  rejectionScope = "USER";
  rejectionRule = "MAX_UNITS_PER_REQUEST";
} else if (accountUsage.usedUnits + requestedUnits > accountPlan.monthlyAllowance) {
  rejectionScope = "ACCOUNT";
  rejectionRule = "MONTHLY_ALLOWANCE";
} else if (userUsage.usedUnits + requestedUnits > userPlan.monthlyAllowance) {
  rejectionScope = "USER";
  rejectionRule = "MONTHLY_ALLOWANCE";
}
```

**2. Why a problem.** To test "what happens when only the user's monthly rule fails?" you needed Postgres, Fastify, an account, a user and two plans. Slow, indirect, and nobody had written those cases as unit tests.

**3. Principles.** SRP, testability, DIP (the rule should not depend on infrastructure).

**4. What changed.** `src/modules/usage/quota.policy.ts` exports `evaluateQuota(input)` and `remaining()`:

```ts
function firstViolatedRule(input: QuotaInput): QuotaRejection | null {
  const { requestedUnits, accountPlan, userPlan, accountUsed, userUsed } = input;

  if (requestedUnits > accountPlan.maxUnitsPerRequest)
    return { scope: "ACCOUNT", rule: "MAX_UNITS_PER_REQUEST" };
  if (requestedUnits > userPlan.maxUnitsPerRequest)
    return { scope: "USER", rule: "MAX_UNITS_PER_REQUEST" };
  if (accountUsed + requestedUnits > accountPlan.monthlyAllowance)
    return { scope: "ACCOUNT", rule: "MONTHLY_ALLOWANCE" };
  if (userUsed + requestedUnits > userPlan.monthlyAllowance)
    return { scope: "USER", rule: "MONTHLY_ALLOWANCE" };
  return null;
}
```

**5. Why this approach.** Early returns keep the order obvious. The function takes plain values (`bigint`), so no mocking is needed.

**6. Alternatives.** (a) A `Rule` interface with one class per rule: more code for four fixed rules (YAGNI). (b) Leave it inline: keeps the testability problem.

**7. Trade-offs.** One more file, and the caller maps the result into a snapshot.

**8. Correctness.** Comparisons were copied verbatim. 21 unit tests (`test/unit/quota.policy.test.ts`) prove order, equality boundaries, no change on rejection, clamping, zero limits and BigInt precision beyond 2^53. The usage and edge-case integration suites still pass untouched.

**9. Where.** `src/modules/usage/quota.policy.ts`; used in `usage.service.ts` (`evaluateQuota({...})`).

**10. Explain it.** *"The business rule is now a pure function: limits and counters in, decision out. It has no idea Fastify or Postgres exist, so I can test every rule and boundary in milliseconds."*

**بالعربي:** القاعدة صارت دالة نقية: تأخذ الأرقام وترجع القرار. بدون قاعدة بيانات وبدون HTTP. الترتيب (حدّ الطلب للحساب ← للمستخدم ← الشهري للحساب ← للمستخدم) جزء من العقد لأنه يحدد سبب الرفض الذي يراه العميل.

---

### Change B — `consumeUsage` split into workflow + repository

**1. Original problem.** One transaction callback of ~241 lines did everything (`usage.service.ts:103–344` originally). It even defined a local closure `findExistingDecision` that held a 15-line select.

**Original excerpt:**

```ts
return db.transaction(async (tx) => {
  const [user] = await tx.select({ id: users.id }).from(users)
    .where(and(eq(users.accountId, accountId), eq(users.externalUserId, input.userId)))
    .limit(1);
  if (!user) throw new UsageUserNotFoundError();

  const findExistingDecision = async () => { /* 20 lines of SQL */ };
  const existingDecision = await findExistingDecision();
  ...
  const [lockedAccount] = await tx.select(...).from(accounts)
    .where(eq(accounts.id, accountId)).for("update").limit(1);
  ...                      // ~200 more lines: locks, inserts, plans, rules, updates, history
```

**2. Why a problem.** You could not see the business steps for the SQL. Changing one step (e.g. history persistence) meant reading everything.

**3. Principles.** SRP, separation of concerns, readability.

**4. What changed.** The service reads like a checklist:

```ts
return db.transaction(async (tx) => {
  const user = await findUserByExternalId(tx, accountId, input.userId);
  if (!user) throw new UsageUserNotFoundError();

  const existingDecision = await findDecision(tx, accountId, input.requestId);
  if (existingDecision) return replayDecision(existingDecision, user.id, requestedUnits);

  const lockedAccount = await lockAccount(tx, accountId);        // 1
  const lockedUser    = await lockUser(tx, accountId, user.id);  // 2
  await ensureMonthlyUsageRows(tx, accountId, user.id, monthStart);
  const usage = await lockMonthlyUsage(tx, accountId, user.id, monthStart); // 3 + 4

  const decisionAfterLock = await findDecision(tx, accountId, input.requestId);
  if (decisionAfterLock) return replayDecision(decisionAfterLock, user.id, requestedUnits);

  const accountPlan = await findPlanRecord(tx, lockedAccount.currentPlanId);
  const userPlan    = await findPlanRecord(tx, lockedUser.currentPlanId);
  const evaluation  = evaluateQuota({ requestedUnits, accountPlan, userPlan,
                                      accountUsed: usage.accountUsedUnits, userUsed: usage.userUsedUnits });
  if (evaluation.rejection === null) await setMonthlyUsage(tx, { ... });
  await insertDecision(tx, { ... });
  return formatDecision(snapshot);
});
```

**5. Why.** The workflow keeps the **same single transaction and the same sequence**; only the SQL moved. Every repository function takes `tx` as its first argument, so it is impossible to accidentally run a query outside the transaction.

**6. Alternatives.** (a) Generic `Repository<T>` wrapping Drizzle: no value, just a pass-through. (b) Interface + dependency injection to unit-test the workflow with fakes: adds an abstraction used only by tests. (c) Leave it: keeps the god function.

**7. Trade-offs.** The lock order is now spread across calls instead of visible in one block. I mitigated that with comments in `usage.service.ts` and `db/transaction.ts`, and with the concurrency tests that would fail if the order changed.

**8. Correctness.** All awaits stay sequential (no `Promise.all` inside the transaction). The month is still computed **before** the transaction. The `quota-edge-cases` rollback test and the `plan-concurrency` suite pass unmodified, plus 3 extra repeat runs and k6 concurrency/idempotency.

**9. Where.** `usage.service.ts` (`consumeUsage`), `usage.repository.ts` (`findUserByExternalId`, `findDecision`, `lockUser`, `ensureMonthlyUsageRows`, `lockMonthlyUsage`, `findPlanRecord`, `setMonthlyUsage`, `insertDecision`).

**10. Explain it.** *"I made the service tell the business story and pushed the SQL down. The invariants didn't move: one transaction, four locks in a fixed order, two idempotency lookups."*

**بالعربي:** لم أغيّر شيئاً في الـ transaction ولا في ترتيب الأقفال. فقط نقلت الاستعلامات إلى دوال صغيرة تأخذ `tx`. هكذا الـ service يقرأ كقائمة خطوات.

---

### Change C — `lockAccount` and the documented lock order

**1. Problem.** The same "lock the account row `FOR UPDATE`" snippet existed in 4 services (usage consume, plan update, user plan change, account plan change).

**Original (one of four):**

```ts
const [account] = await tx
  .select({ id: accounts.id })
  .from(accounts)
  .where(eq(accounts.id, accountId))
  .for("update")
  .limit(1);
```

**2. Why a problem.** The lock order is a **system invariant** that prevents deadlocks and decides which plan limits apply. It had no single home; a future edit to one copy could silently break the guarantee.

**3. Principles.** DRY, encapsulation of an invariant.

**4. What changed.** `src/db/transaction.ts`:

```ts
export async function lockAccount(tx: DbTransaction, accountId: string) {
  const [account] = await tx
    .select({ id: accounts.id, name: accounts.name, currentPlanId: accounts.currentPlanId })
    .from(accounts).where(eq(accounts.id, accountId)).for("update").limit(1);
  return account; // undefined if missing; each caller keeps its own error
}
```

**5. Why.** Taking `tx` guarantees the lock is held by the caller's transaction. Returning `undefined` lets each caller keep its own "not found" error and message.

**6. Alternatives.** Throw inside the helper (would unify error messages: behavior change). Leave duplicates (no single home).

**7. Trade-offs.** It selects a few more columns than some callers need; the row lock is the same.

**8. Correctness.** `plan-concurrency` (10 tests) checks that a consume queued behind a plan switch sees the new plan and vice versa.

**9. Where.** `src/db/transaction.ts`; called from `usage.service.ts`, `plan.service.ts` (`updatePlan`), `user.service.ts` (`changeUserPlan`), `account.service.ts` (`changeAccountPlan`).

**10. Explain it.** *"Every quota-affecting operation starts by locking the account. Now that rule lives in one documented function."*

**بالعربي:** القفل الأول دائماً على الـ account. من يحصل عليه أولاً يحدد هل تُطبّق الخطة القديمة أم الجديدة، وبما أن الكل يأخذ الأقفال بنفس الترتيب فلا يحدث deadlock.

---

### Change D — `isUniqueViolation(error, constraintName)`

**1.** Two identical loops walked the `cause` chain looking for Postgres code `23505` on a specific constraint (`isDuplicateCustomPlanError`, `isDuplicateUserError`).
**2–3.** DRY; the Drizzle error-wrapping detail should be known in one place.
**4.** `src/db/errors.ts`; the old functions became one-line wrappers that pass their constraint name.
**5–6.** Passing the constraint name keeps handling specific: an *unrelated* unique violation must still be a real error (500), not a friendly 409. Alternative: match only on code `23505` (too broad).
**7.** One extra import. **8.** `plans` (duplicate → 409) and `users` (duplicate → 409) suites pass.
**9.** `src/db/errors.ts`; `plan.service.ts`, `user.service.ts`.
**10.** *"It's the same check with the constraint as a parameter, so a wrong constraint never turns into a misleading 409."*

---

### Change E — Domain errors were NOT merged (a decision about *not* refactoring)

**Problem noticed.** `PlanNotAccessibleError` is defined in both `plan.service.ts` and `user.service.ts`.

**Why I kept them.** They look identical but map to different responses:

| Where | HTTP response |
|---|---|
| `plan.routes.ts` | 404 `{"error":"Plan not found"}` |
| `user.routes.ts` | 404 `{"error":"Not found"}` (a generic body that covers both "user not found" and "plan not accessible"; the original code does not record why — don't claim a reason in the interview) |

Merging "because the names match" would have changed an API body. Same status code, different body, and the body is part of the contract. Only the two usage errors were moved (to `usage.errors.ts`) unchanged.

**Principle.** Correctness over tidiness; don't unify by name, unify by meaning.
**Explain it.** *"Two classes with the same name aren't automatically duplicates. I checked every `instanceof` site and the response each maps to, and left them separate. Renaming one would be a safe follow-up, but not part of a no-behavior-change refactor."*

**بالعربي:** تشابه الأسماء ليس تشابه المعنى. تحققت من كل `instanceof` ومن الـ response، وكانت الرسائل مختلفة، فتركتها منفصلة.

---

### Change F — Read endpoints, mapper and month helpers

**1.** `getAccountUsage` and `getUserUsage` were near-copies; BigInt→string mapping was spread inside the service.
**4.** `usage-query.service.ts` holds the three reads; `usage.mapper.ts` has `formatUsageSummary`, `formatHistoryItem`, `formatDecision`; `usage-month.ts` has the UTC month helpers.
**5.** The two reads differ in their keys and errors, so only the *shape* (`formatUsageSummary`) is shared. The queries stay explicit.
**6.** One generic "usage of subject" function: hides intent; rejected.
**7.** More small files. **8.** `usage-read` (10 tests) passes; JSON key order is preserved (`accountId`/`externalUserId` first, then `month`, `used`, ...).
**9.** `src/modules/usage/usage-query.service.ts`, `usage.mapper.ts`, `usage-month.ts`.
**10.** *"Reads never lock or write, so they use the pool directly; they live apart from the transactional write path."*

---

### Change G — Frontend decomposition

**1.** `client/src/App.tsx` had 982 lines: sessionStorage code, formatters, five pages, a combobox, ten small components.
**2.** Hard to navigate; unrelated changes collided; the most reusable parts (e.g. `RecentUserInput`) were buried.
**3.** SRP, cohesion, separation of concerns.
**4.** Feature folders (`features/users/UsersPage.tsx`, `features/plans/…`), shared components (`components/common/*`), hooks (`useSession`, `useRecentUsers`, `useToast`), utils. `app/App.tsx` (119 lines) only wires shared state and switches pages.
**5.** State stays where it is used. The three things several pages need (session, recent users, toast) live in hooks owned by `App`.
**6.** React Context (props are only 1–2 levels deep, so not needed); Redux/React Query (new dependencies, not approved and not justified).
**7.** Some prop passing remains. Component bodies were moved verbatim instead of being tidied, so the diff is a pure move and risk stays low; the dense JSX one-liners are still dense.
**8.** Same `sessionStorage` keys (`quota-console-session`, `quota-console-users:<accountId>`). The **production CSS bundle hash is identical** before/after. The Playwright E2E (sessionStorage + RecentUserInput) passes before and after. `tsc` is clean even with `--noUnusedLocals`.
**9.** `client/src/app/App.tsx`, `client/src/features/*`, `client/src/hooks/*`.
**10.** *"I treated it as a move, not a rewrite. The only logic changes were removing an unused parameter and sharing one percent/tone calculation that was duplicated."*

**بالعربي:** نقلت الكود كما هو إلى ملفات حسب الـ feature. لم أعدّل التصميم ولا المنطق. دليل الثبات: نفس ملف الـ CSS (نفس الـ hash) ونجاح اختبار الـ E2E.

---

### Change H — Shared test helpers (and a trap I avoided)

**1.** `lockAccount`/`countLockWaiters`/`waitForLockWaiters` were copy-pasted into `plan-concurrency` and `quota-edge-cases`; `UsageDecision` was declared in three test files.
**2–3.** DRY in tests; a bug fix would need two edits.
**4.** `test/helpers/concurrency.ts` (`holdAccountLock`, `countLockWaiters`, `waitForLockWaiters`), `test/helpers/types.ts` (`UsageDecision`). The helper was renamed `holdAccountLock` to avoid confusion with the production `lockAccount`.
**The trap.** The two copies were not identical: one used `Date.now()` and the other `performance.now()` for its timeout. The rollover test mocks the global `Date`, which freezes `Date.now()`, so a `Date.now()` deadline would never expire. The shared helper uses `performance.now()` and documents why.
**6.** Merge everything (fixtures, cleanup): rejected, because those differ in real ways (see report §11).
**7.** Fixture duplication remains as documented debt.
**8.** Both suites pass; the diff removed no assertion.
**9.** `test/helpers/*`; used by `plan-concurrency` and `quota-edge-cases`.
**10.** *"Deterministic concurrency: hold a real row lock from a separate connection, start requests, wait until Postgres reports them blocked, then release. No sleeps decide the order."*

---

## 3. Code tracing exercises

### Exercise 1 — An exact retry

Request: `POST /usage/consume {userId:"u1", units:10, requestId:"r1"}` sent twice.

1. `usage.routes.ts` → `authenticateApiKey` → `consumeUsageSchema.safeParse`.
2. `consumeUsage` → `findUserByExternalId` → `findDecision`: nothing yet.
3. Locks 1–4, then `findDecision` again: still nothing.
4. `evaluateQuota` → accepted → `setMonthlyUsage` → `insertDecision` → commit.
5. Second request: `findDecision` finds the stored row → `replayDecision` sees same user and units → returns the **original** snapshot. Counters are not touched.

*Question to answer yourself:* what happens if the second request has `units: 11`? (→ `IdempotencyConflictError` → HTTP 409 `"Idempotency conflict"`, still no counter change.)

### Exercise 2 — Two concurrent identical requests

A and B arrive together with the same `requestId`.
1. Both pass the first `findDecision` (nothing stored).
2. A gets the account lock; B waits.
3. A inserts the decision and commits.
4. B gets the lock, runs the **second** `findDecision` and finds A's row → replays it. No double consumption.
5. If both somehow reached the insert, the unique `(account_id, request_id)` constraint is the last guard.

*Why do we need the second lookup if the constraint exists?* So B returns a normal replay instead of failing with a constraint error, and without having to retry.

### Exercise 3 — Plan change racing a consume

`PATCH /users/u1/plan` (Basic→Premium) and a consume arrive together.
Both call `lockAccount` first. Whoever wins decides which plan applies; the loser then reads the committed state. `consumeUsage` reads plans only **after** the locks (`findPlanRecord`), so it can never evaluate with a stale plan.

### Exercise 4 — Why rejected requests are stored but counters don't move

`evaluateQuota` returns `accountUsedAfter = accountUsed` when `rejection !== null`. In `consumeUsage`, `setMonthlyUsage` runs only when `evaluation.rejection === null`, but `insertDecision` always runs, so history keeps the rejection and the limits that produced it.

### Exercise 5 — Month rollover

`monthStart` is computed once before `db.transaction`. A request that arrives at `23:59:59.9` UTC on the last day and waits on a lock past midnight is still accounted to the month it arrived in. The `quota-edge-cases` rollover test proves this by mocking `Date`.

---

## 4. Reviewer questions and answers

Format: **Q**, English answer, then *جوهر الإجابة*.

**Q1. What is the single most important refactoring you made?**
Extracting the quota decision into a pure function and shrinking `consumeUsage` into a readable workflow. It makes the most important rule unit-testable and keeps the transactional guarantees visible.
*جوهر الإجابة:* القاعدة صارت دالة نقية، والـ workflow أوضح.

**Q2. How do you know you didn't change behavior?**
All 97 existing integration tests pass unmodified (no assertion edited), plus 21 new unit tests, repeated runs of the concurrency suites, the E2E, a Docker smoke test, and k6 correctness scenarios. API files and the schema weren't touched.
*جوهر الإجابة:* الاختبارات القديمة كما هي + أدلة إضافية.

**Q3. Why didn't you introduce interfaces or dependency injection?**
The code is functional, and an interface used only so tests can swap a fake adds indirection without a user. Passing `tx` explicitly already gives explicit dependencies. I'd add an interface only when a second implementation or a real test need appears.
*جوهر الإجابة:* YAGNI.

**Q4. Which SOLID principles apply and which don't?**
SRP (workflow/policy/repository split) and DIP (the rule depends on nothing) apply most. ISP shows up as narrow functions. OCP is partly there (a new rule touches one function). LSP doesn't apply because there is no inheritance, and I didn't add any to "demonstrate" it.
*جوهر الإجابة:* طبّقت ما ينفع فقط.

**Q5. Explain the lock order and why it matters.**
`Account → User → Account monthly usage → User monthly usage`. Every quota-affecting operation takes locks in this order, so transactions can't deadlock each other, and whichever transaction gets the account lock first decides whether old or new plan limits apply.
*جوهر الإجابة:* ترتيب ثابت = لا deadlock + قرار واضح للخطة.

**Q6. Why lock the account first for plan changes too?**
A plan change affects limits used by consumption. If it didn't serialize with consumption on the same first lock, a consume could evaluate with a stale plan while the switch commits. Account-first serialization makes "before or after" well defined.

**Q7. Why check idempotency twice?**
The first lookup is a cheap fast path. The second runs *after* acquiring the locks because a concurrent duplicate may have committed while we waited. The unique `(account_id, request_id)` constraint is the final safety net.

**Q8. What does a conflicting retry do?**
Same `requestId` with a different user or different units raises `IdempotencyConflictError`, mapped to HTTP 409. Nothing is consumed, and the original decision is untouched.

**Q9. Why are BigInts serialized as strings?**
JSON numbers lose precision above 2^53. The policy uses `bigint`, and the mapper converts to strings. A unit test checks correctness around `MAX_SAFE_INTEGER * 10`.

**Q10. What is clamped and why?**
`remaining = max(limit - used, 0)`. After a plan is lowered below existing usage, `used` is preserved but remaining must not be negative.

**Q11. How is "equality at the boundary" handled?**
Rules use strict `>`. A request that lands exactly on the limit is accepted; one more unit is rejected. Both directions are in the unit tests.

**Q12. Why is the month computed before the transaction?**
So a request that arrives just before a UTC month boundary is accounted to that month even if it waits on a lock past midnight. Otherwise a long wait could shift the month.

**Q13. Why does every repository function take `tx`?**
It makes using the wrong connection impossible: queries run inside the transaction that holds the locks. A function using the global `db` would silently escape the transaction and could break atomicity.

**Q14. Why not wrap Drizzle in a generic repository?**
It would add a layer that merely forwards calls. My repository functions are specific (`lockMonthlyUsage`, `insertDecision`) and carry meaning: lock position and what is stored.

**Q15. What happens if persisting the decision fails after counters were updated?**
Both are in one transaction, so it rolls back: no counter change, no history row. The `quota-edge-cases` test injects a database trigger failure and verifies zero rows, then retries the same `requestId` successfully.

**Q16. How do your concurrency tests stay deterministic?**
A separate connection holds `SELECT … FOR UPDATE` on the account, requests are started, and the test polls `pg_stat_activity` until Postgres reports them blocked before releasing. Ordering comes from observed database state, not sleeps. The one sensitivity is that the waiter count is database-wide, so those suites must run sequentially.

**Q17. Why `performance.now()` in the shared helper?**
The rollover test replaces the global `Date` with `mock.timers`, which freezes `Date.now()`. A `Date.now()` deadline would never expire. `performance.now()` isn't affected.

**Q18. Why didn't you merge `PlanNotAccessibleError` classes?**
They map to different response bodies (`"Plan not found"` vs a generic `"Not found"`). Merging by name would change the API contract. I checked each `instanceof` site first.

**Q19. How did you prevent the frontend refactor from changing UI?**
Component bodies were moved mechanically; the only edits were removing an unused parameter and sharing one percent/tone helper. The built CSS bundle hash is identical, `sessionStorage` keys are unchanged, and the Playwright E2E (including the recent-users flow) passes before and after.

**Q20. Why feature folders rather than Redux or Context?**
State is shared by few components and only 1–2 levels deep. Hooks for session/recent users/toast cover it. Adding a state library would be a new dependency without a problem to solve.

**Q21. What does `useRecentUsers` do and what is its known weakness?**
It keeps the 8 most recently used user ids per account in `sessionStorage` (`quota-console-users:<accountId>`). The known weakness is that it writes storage inside a state updater, which is impure. I kept it to preserve exact state semantics, and I listed it as debt.

**Q22. What would you do next if you had more time?**
Share the integration-test fixtures carefully (their cleanup differs in FK-safe order), add DB-free tests for the workflow only if a real need justifies a repository interface, add ESLint and `noUnusedLocals`, and add frontend unit tests (needs a new dependency, so it needs approval).

**Q23. What is the biggest risk you took, and how did you control it?**
Splitting `consumeUsage`, because lock order and transaction scope are the core guarantees. Control: sequential awaits in the original order, `tx`-only repository functions, running the full suite after each step, and repeating the concurrency suites.

**Q24. What did the refactoring NOT improve?**
Security behavior and transactional correctness were already sound and are unchanged. Test fixtures are still duplicated, and the workflow has no DB-free test. I'd rather say so than overstate the result.

**Q25. (Bonus) Why is `schema.ts` still one file?**
It's cohesive, and `plans` and `accounts` reference each other (`AnyPgColumn`), so splitting would force circular imports. `drizzle.config.ts` also pins its path. A split would add risk and no clarity.

---

## 5. Things to be honest about

* Total line count **increased**; the goal was responsibility separation, not fewer lines.
* The E2E baseline was run by the project owner the first time because the tooling denied launching it; later runs were executed during the refactor.
* The manual concurrency script and k6 load/stress were not run (see the report §12).
* Scores in the report are qualitative judgments.

## 6. Cheat sheet: where is everything?

| Topic | File |
|---|---|
| Consume workflow | `src/modules/usage/usage.service.ts` → `consumeUsage` |
| Quota rule | `src/modules/usage/quota.policy.ts` → `evaluateQuota` |
| SQL for the workflow | `src/modules/usage/usage.repository.ts` |
| Read endpoints | `src/modules/usage/usage-query.service.ts` |
| Account lock + lock order doc | `src/db/transaction.ts` → `lockAccount` |
| Unique-violation check | `src/db/errors.ts` → `isUniqueViolation` |
| Domain errors → HTTP | `src/modules/*/*.routes.ts` |
| Unit tests | `test/unit/quota.policy.test.ts` (`npm run test:unit`) |
| Concurrency helpers | `test/helpers/concurrency.ts` |
| App shell and hooks | `client/src/app/App.tsx`, `client/src/hooks/*` |
| Feature pages | `client/src/features/*` |
