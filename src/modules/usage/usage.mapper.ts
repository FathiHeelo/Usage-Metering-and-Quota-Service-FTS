import { remaining, type QuotaScope, type RejectionRule } from "./quota.policy.js";

// Mapping from stored/computed values to the public JSON shapes.
// BigInt values are serialized as strings so precision is never lost in JSON.

/** The persisted outcome of one consume request (also what a replay returns). */
export interface DecisionSnapshot {
  requestId: string;
  units: bigint;
  status: "ACCEPTED" | "REJECTED";
  rejectionScope: QuotaScope | null;
  rejectionRule: RejectionRule | null;
  accountUsedAfter: bigint;
  accountRemainingAfter: bigint;
  userUsedAfter: bigint;
  userRemainingAfter: bigint;
}

export function formatDecision(snapshot: DecisionSnapshot) {
  const result = {
    accepted: snapshot.status === "ACCEPTED",
    requestId: snapshot.requestId,
    units: snapshot.units.toString(),
    account: {
      used: snapshot.accountUsedAfter.toString(),
      remaining: snapshot.accountRemainingAfter.toString(),
    },
    user: {
      used: snapshot.userUsedAfter.toString(),
      remaining: snapshot.userRemainingAfter.toString(),
    },
  };

  if (snapshot.status === "REJECTED") {
    return {
      ...result,
      rejection: {
        scope: snapshot.rejectionScope,
        rule: snapshot.rejectionRule,
      },
    };
  }

  return result;
}

export interface CurrentPlanRow {
  planId: string;
  planName: string;
  planScope: "ACCOUNT" | "USER";
  monthlyAllowance: bigint;
  maxUnitsPerRequest: bigint;
}

/** Shape shared by the account and user usage read endpoints. */
export function formatUsageSummary(
  month: string,
  used: bigint,
  plan: CurrentPlanRow,
) {
  return {
    month,
    used: used.toString(),
    monthlyLimit: plan.monthlyAllowance.toString(),
    remaining: remaining(plan.monthlyAllowance, used).toString(),
    currentPlan: {
      id: plan.planId,
      name: plan.planName,
      scope: plan.planScope,
      monthlyAllowance: plan.monthlyAllowance.toString(),
      maxUnitsPerRequest: plan.maxUnitsPerRequest.toString(),
    },
  };
}

export interface HistoryRow {
  requestId: string;
  externalUserId: string;
  units: bigint;
  status: "ACCEPTED" | "REJECTED";
  rejectionScope: QuotaScope | null;
  rejectionRule: RejectionRule | null;
  createdAt: Date;
  accountUsedAfter: bigint;
  accountRemainingAfter: bigint;
  userUsedAfter: bigint;
  userRemainingAfter: bigint;
}

export function formatHistoryItem(row: HistoryRow) {
  return {
    requestId: row.requestId,
    externalUserId: row.externalUserId,
    units: row.units.toString(),
    status: row.status,
    rejection:
      row.status === "REJECTED"
        ? { scope: row.rejectionScope, rule: row.rejectionRule }
        : null,
    createdAt: row.createdAt.toISOString(),
    account: {
      usedAfter: row.accountUsedAfter.toString(),
      remainingAfter: row.accountRemainingAfter.toString(),
    },
    user: {
      usedAfter: row.userUsedAfter.toString(),
      remainingAfter: row.userRemainingAfter.toString(),
    },
  };
}
