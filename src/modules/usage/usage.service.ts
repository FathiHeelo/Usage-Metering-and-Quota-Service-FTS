import { db } from "../../db/index.js";
import { lockAccount } from "../../db/transaction.js";
import { evaluateQuota } from "./quota.policy.js";
import { currentUtcMonthStart } from "./usage-month.js";
import {
  IdempotencyConflictError,
  UsageUserNotFoundError,
} from "./usage.errors.js";
import { formatDecision, type DecisionSnapshot } from "./usage.mapper.js";
import {
  ensureMonthlyUsageRows,
  findDecision,
  findPlanRecord,
  findUserByExternalId,
  insertDecision,
  lockMonthlyUsage,
  lockUser,
  setMonthlyUsage,
  type StoredDecision,
} from "./usage.repository.js";
import type { ConsumeUsageInput } from "./usage.schema.js";

/**
 * A retried requestId is only a valid replay if it carries the same input.
 * Same user and same units returns the stored decision; anything else is a
 * conflict (HTTP 409) so a client bug cannot silently reuse another request's
 * result.
 */
function replayDecision(
  existing: StoredDecision,
  userId: string,
  units: bigint,
) {
  if (existing.userId !== userId || existing.units !== units) {
    throw new IdempotencyConflictError();
  }
  return formatDecision(existing);
}

/**
 * Consumes usage atomically against both the account and the user quota.
 *
 * Everything below runs in ONE transaction, so the counter updates and the
 * stored decision commit together or not at all (a failure while persisting
 * the decision rolls the counters back too). The workflow:
 *   1. resolve the user and replay a previously stored decision (fast path)
 *   2. take the row locks in the global order (see db/transaction.ts)
 *   3. look the decision up again: a concurrent duplicate may have committed
 *      while we waited for the locks
 *   4. evaluate the quota with the plans that apply under the locks
 *   5. increment counters (accepted only) and store the decision snapshot
 */
export async function consumeUsage(accountId: string, input: ConsumeUsageInput) {
  const requestedUnits = BigInt(input.units);
  // Decided once, before the transaction starts: a request that enters just
  // before a UTC month boundary is accounted to the month it arrived in, even
  // if it waits on a lock past midnight.
  const monthStart = currentUtcMonthStart();

  return db.transaction(async (tx) => {
    const user = await findUserByExternalId(tx, accountId, input.userId);
    if (!user) {
      throw new UsageUserNotFoundError();
    }

    const existingDecision = await findDecision(tx, accountId, input.requestId);
    if (existingDecision) {
      return replayDecision(existingDecision, user.id, requestedUnits);
    }

    // Lock order: account -> user -> account monthly usage -> user monthly
    // usage. Plan switches and custom-plan edits take the same leading locks,
    // so whichever transaction gets the account lock first defines whether
    // the old or the new plan limits apply.
    const lockedAccount = await lockAccount(tx, accountId);
    if (!lockedAccount) {
      throw new Error("Authenticated account could not be locked");
    }

    const lockedUser = await lockUser(tx, accountId, user.id);
    if (!lockedUser) {
      throw new UsageUserNotFoundError();
    }

    await ensureMonthlyUsageRows(tx, accountId, user.id, monthStart);
    const usage = await lockMonthlyUsage(tx, accountId, user.id, monthStart);
    if (!usage) {
      throw new Error("Monthly usage rows could not be locked");
    }

    const decisionAfterLock = await findDecision(tx, accountId, input.requestId);
    if (decisionAfterLock) {
      return replayDecision(decisionAfterLock, user.id, requestedUnits);
    }

    const accountPlan = await findPlanRecord(tx, lockedAccount.currentPlanId);
    const userPlan = await findPlanRecord(tx, lockedUser.currentPlanId);
    if (!accountPlan || !userPlan) {
      throw new Error("Current quota plan could not be loaded");
    }

    const evaluation = evaluateQuota({
      requestedUnits,
      accountPlan,
      userPlan,
      accountUsed: usage.accountUsedUnits,
      userUsed: usage.userUsedUnits,
    });

    // A rejected request must not change any counter, but it is still stored.
    if (evaluation.rejection === null) {
      await setMonthlyUsage(tx, {
        accountId,
        userId: user.id,
        monthStart,
        accountUsedAfter: evaluation.accountUsedAfter,
        userUsedAfter: evaluation.userUsedAfter,
      });
    }

    const snapshot: DecisionSnapshot = {
      requestId: input.requestId,
      units: requestedUnits,
      status: evaluation.rejection === null ? "ACCEPTED" : "REJECTED",
      rejectionScope: evaluation.rejection?.scope ?? null,
      rejectionRule: evaluation.rejection?.rule ?? null,
      accountUsedAfter: evaluation.accountUsedAfter,
      accountRemainingAfter: evaluation.accountRemainingAfter,
      userUsedAfter: evaluation.userUsedAfter,
      userRemainingAfter: evaluation.userRemainingAfter,
    };

    await insertDecision(tx, {
      accountId,
      userId: user.id,
      monthStart,
      snapshot,
      accountPlan,
      userPlan,
    });

    return formatDecision(snapshot);
  });
}
