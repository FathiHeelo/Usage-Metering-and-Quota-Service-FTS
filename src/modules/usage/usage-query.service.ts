import { and, count, desc, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  accountMonthlyUsage,
  accounts,
  plans,
  usageRequests,
  userMonthlyUsage,
  users,
} from "../../db/schema.js";
import { UsageUserNotFoundError } from "./usage.errors.js";
import { formatHistoryItem, formatUsageSummary } from "./usage.mapper.js";
import { resolveMonth } from "./usage-month.js";
import type { UsageHistoryQuery, UsageMonthQuery } from "./usage.schema.js";

// Read-only usage endpoints. These never lock rows and never write, so they
// use the shared `db` pool directly instead of a transaction.

const currentPlanColumns = {
  planId: plans.id,
  planName: plans.name,
  planScope: plans.scope,
  monthlyAllowance: plans.monthlyAllowance,
  maxUnitsPerRequest: plans.maxUnitsPerRequest,
};

export async function getAccountUsage(
  accountId: string,
  query: UsageMonthQuery,
) {
  const { month, monthStart } = resolveMonth(query);
  const [account] = await db
    .select({ id: accounts.id, ...currentPlanColumns })
    .from(accounts)
    .innerJoin(plans, eq(accounts.currentPlanId, plans.id))
    .where(eq(accounts.id, accountId))
    .limit(1);

  if (!account) {
    throw new Error("Authenticated account or current plan was not found");
  }

  const [usage] = await db
    .select({ usedUnits: accountMonthlyUsage.usedUnits })
    .from(accountMonthlyUsage)
    .where(
      and(
        eq(accountMonthlyUsage.accountId, accountId),
        eq(accountMonthlyUsage.monthStart, monthStart),
      ),
    )
    .limit(1);

  return {
    accountId: account.id,
    ...formatUsageSummary(month, usage?.usedUnits ?? 0n, account),
  };
}

export async function getUserUsage(
  accountId: string,
  externalUserId: string,
  query: UsageMonthQuery,
) {
  const { month, monthStart } = resolveMonth(query);
  const [user] = await db
    .select({
      id: users.id,
      externalUserId: users.externalUserId,
      ...currentPlanColumns,
    })
    .from(users)
    .innerJoin(plans, eq(users.currentPlanId, plans.id))
    .where(
      and(
        eq(users.accountId, accountId),
        eq(users.externalUserId, externalUserId),
      ),
    )
    .limit(1);

  if (!user) {
    throw new UsageUserNotFoundError();
  }

  const [usage] = await db
    .select({ usedUnits: userMonthlyUsage.usedUnits })
    .from(userMonthlyUsage)
    .where(
      and(
        eq(userMonthlyUsage.userId, user.id),
        eq(userMonthlyUsage.monthStart, monthStart),
      ),
    )
    .limit(1);

  return {
    externalUserId: user.externalUserId,
    ...formatUsageSummary(month, usage?.usedUnits ?? 0n, user),
  };
}

export async function getUsageHistory(
  accountId: string,
  query: UsageHistoryQuery,
) {
  const conditions = [eq(usageRequests.accountId, accountId)];

  if (query.externalUserId !== undefined) {
    conditions.push(eq(users.externalUserId, query.externalUserId));
  }
  if (query.status !== undefined) {
    conditions.push(eq(usageRequests.status, query.status));
  }
  if (query.month !== undefined) {
    conditions.push(eq(usageRequests.monthStart, `${query.month}-01`));
  }

  const where = and(...conditions);
  const [totalRow] = await db
    .select({ total: count() })
    .from(usageRequests)
    .innerJoin(
      users,
      and(
        eq(usageRequests.userId, users.id),
        eq(usageRequests.accountId, users.accountId),
      ),
    )
    .where(where);
  const rows = await db
    .select({
      requestId: usageRequests.requestId,
      externalUserId: users.externalUserId,
      units: usageRequests.units,
      status: usageRequests.status,
      rejectionScope: usageRequests.rejectionScope,
      rejectionRule: usageRequests.rejectionRule,
      createdAt: usageRequests.createdAt,
      accountUsedAfter: usageRequests.accountUsedAfter,
      accountRemainingAfter: usageRequests.accountRemainingAfter,
      userUsedAfter: usageRequests.userUsedAfter,
      userRemainingAfter: usageRequests.userRemainingAfter,
    })
    .from(usageRequests)
    .innerJoin(
      users,
      and(
        eq(usageRequests.userId, users.id),
        eq(usageRequests.accountId, users.accountId),
      ),
    )
    .where(where)
    // id is the tiebreaker so pages stay stable for rows with equal timestamps.
    .orderBy(desc(usageRequests.createdAt), desc(usageRequests.id))
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);

  return {
    items: rows.map(formatHistoryItem),
    page: query.page,
    limit: query.limit,
    total: totalRow?.total ?? 0,
  };
}
