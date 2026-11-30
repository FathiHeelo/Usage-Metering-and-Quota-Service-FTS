import { and, eq } from "drizzle-orm";
import {
  accountMonthlyUsage,
  plans,
  usageRequests,
  userMonthlyUsage,
  users,
} from "../../db/schema.js";
import type { DbTransaction } from "../../db/transaction.js";
import type { PlanLimits } from "./quota.policy.js";
import type { DecisionSnapshot } from "./usage.mapper.js";

// Persistence for the consume-usage workflow.
//
// Every function takes the caller's transaction (`tx`) and never uses the
// global `db`: they only make sense inside the transaction that owns the row
// locks, and using another connection would silently escape that transaction.
// Callers must invoke them sequentially, in the lock order documented in
// db/transaction.ts. This module holds queries only; business rules live in
// quota.policy.ts and the workflow lives in usage.service.ts.

export interface PlanRecord extends PlanLimits {
  id: string;
}

export interface StoredDecision extends DecisionSnapshot {
  userId: string;
}

/** Plain (non-locking) lookup that resolves the public external id. */
export async function findUserByExternalId(
  tx: DbTransaction,
  accountId: string,
  externalUserId: string,
) {
  const [user] = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.accountId, accountId),
        eq(users.externalUserId, externalUserId),
      ),
    )
    .limit(1);

  return user;
}

/** Looks up a previously stored decision for the (account, requestId) pair. */
export async function findDecision(
  tx: DbTransaction,
  accountId: string,
  requestId: string,
): Promise<StoredDecision | undefined> {
  const [existing] = await tx
    .select({
      userId: usageRequests.userId,
      requestId: usageRequests.requestId,
      units: usageRequests.units,
      status: usageRequests.status,
      rejectionScope: usageRequests.rejectionScope,
      rejectionRule: usageRequests.rejectionRule,
      accountUsedAfter: usageRequests.accountUsedAfter,
      accountRemainingAfter: usageRequests.accountRemainingAfter,
      userUsedAfter: usageRequests.userUsedAfter,
      userRemainingAfter: usageRequests.userRemainingAfter,
    })
    .from(usageRequests)
    .where(
      and(
        eq(usageRequests.accountId, accountId),
        eq(usageRequests.requestId, requestId),
      ),
    )
    .limit(1);

  return existing;
}

/** Second lock in the global order (after the account row). */
export async function lockUser(
  tx: DbTransaction,
  accountId: string,
  userId: string,
) {
  const [lockedUser] = await tx
    .select({ id: users.id, currentPlanId: users.currentPlanId })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.accountId, accountId)))
    .for("update")
    .limit(1);

  return lockedUser;
}

/** Creates this month's counter rows if missing (race-safe via ON CONFLICT). */
export async function ensureMonthlyUsageRows(
  tx: DbTransaction,
  accountId: string,
  userId: string,
  monthStart: string,
): Promise<void> {
  await tx
    .insert(accountMonthlyUsage)
    .values({ accountId, monthStart })
    .onConflictDoNothing();
  await tx
    .insert(userMonthlyUsage)
    .values({ userId, monthStart })
    .onConflictDoNothing();
}

/**
 * Third and fourth locks in the global order: account monthly usage, then
 * user monthly usage. Returns undefined if either row is missing.
 */
export async function lockMonthlyUsage(
  tx: DbTransaction,
  accountId: string,
  userId: string,
  monthStart: string,
) {
  const [accountUsage] = await tx
    .select({ usedUnits: accountMonthlyUsage.usedUnits })
    .from(accountMonthlyUsage)
    .where(
      and(
        eq(accountMonthlyUsage.accountId, accountId),
        eq(accountMonthlyUsage.monthStart, monthStart),
      ),
    )
    .for("update")
    .limit(1);

  const [userUsage] = await tx
    .select({ usedUnits: userMonthlyUsage.usedUnits })
    .from(userMonthlyUsage)
    .where(
      and(
        eq(userMonthlyUsage.userId, userId),
        eq(userMonthlyUsage.monthStart, monthStart),
      ),
    )
    .for("update")
    .limit(1);

  if (!accountUsage || !userUsage) {
    return undefined;
  }

  return {
    accountUsedUnits: accountUsage.usedUnits,
    userUsedUnits: userUsage.usedUnits,
  };
}

/** Reads the plan limits that apply right now (account/user lock already held). */
export async function findPlanRecord(
  tx: DbTransaction,
  planId: string,
): Promise<PlanRecord | undefined> {
  const [plan] = await tx
    .select({
      id: plans.id,
      monthlyAllowance: plans.monthlyAllowance,
      maxUnitsPerRequest: plans.maxUnitsPerRequest,
    })
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);

  return plan;
}

/** Writes the new counters. Only called for accepted requests. */
export async function setMonthlyUsage(
  tx: DbTransaction,
  params: {
    accountId: string;
    userId: string;
    monthStart: string;
    accountUsedAfter: bigint;
    userUsedAfter: bigint;
  },
): Promise<void> {
  const updatedAt = new Date();

  await tx
    .update(accountMonthlyUsage)
    .set({ usedUnits: params.accountUsedAfter, updatedAt })
    .where(
      and(
        eq(accountMonthlyUsage.accountId, params.accountId),
        eq(accountMonthlyUsage.monthStart, params.monthStart),
      ),
    );
  await tx
    .update(userMonthlyUsage)
    .set({ usedUnits: params.userUsedAfter, updatedAt })
    .where(
      and(
        eq(userMonthlyUsage.userId, params.userId),
        eq(userMonthlyUsage.monthStart, params.monthStart),
      ),
    );
}

/**
 * Stores the decision together with the plan limits that produced it, so
 * history stays accurate even if plans change later. The unique
 * (account_id, request_id) constraint is the final idempotency guard.
 */
export async function insertDecision(
  tx: DbTransaction,
  params: {
    accountId: string;
    userId: string;
    monthStart: string;
    snapshot: DecisionSnapshot;
    accountPlan: PlanRecord;
    userPlan: PlanRecord;
  },
): Promise<void> {
  const { snapshot, accountPlan, userPlan } = params;

  await tx.insert(usageRequests).values({
    accountId: params.accountId,
    userId: params.userId,
    requestId: snapshot.requestId,
    units: snapshot.units,
    status: snapshot.status,
    rejectionScope: snapshot.rejectionScope,
    rejectionRule: snapshot.rejectionRule,
    monthStart: params.monthStart,
    accountPlanId: accountPlan.id,
    userPlanId: userPlan.id,
    accountMonthlyLimit: accountPlan.monthlyAllowance,
    accountRequestLimit: accountPlan.maxUnitsPerRequest,
    userMonthlyLimit: userPlan.monthlyAllowance,
    userRequestLimit: userPlan.maxUnitsPerRequest,
    accountUsedAfter: snapshot.accountUsedAfter,
    accountRemainingAfter: snapshot.accountRemainingAfter,
    userUsedAfter: snapshot.userUsedAfter,
    userRemainingAfter: snapshot.userRemainingAfter,
  });
}
