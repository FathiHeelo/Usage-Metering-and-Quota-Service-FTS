/**
 * Pure quota policy: decides whether a consumption request fits the limits.
 *
 * This module intentionally knows nothing about Fastify, HTTP or the database.
 * Callers supply the plan limits and the *already locked* usage counters, and
 * receive a decision. That keeps the business rule independently testable
 * while the transaction and locking stay in the service layer.
 */

export type QuotaScope = "ACCOUNT" | "USER";
export type RejectionRule = "MONTHLY_ALLOWANCE" | "MAX_UNITS_PER_REQUEST";

export interface PlanLimits {
  monthlyAllowance: bigint;
  maxUnitsPerRequest: bigint;
}

export interface QuotaInput {
  requestedUnits: bigint;
  accountPlan: PlanLimits;
  userPlan: PlanLimits;
  /** Units already consumed this UTC month, read under row lock. */
  accountUsed: bigint;
  userUsed: bigint;
}

export interface QuotaRejection {
  scope: QuotaScope;
  rule: RejectionRule;
}

export interface QuotaEvaluation {
  /** null when the request is accepted. */
  rejection: QuotaRejection | null;
  accountUsedAfter: bigint;
  accountRemainingAfter: bigint;
  userUsedAfter: bigint;
  userRemainingAfter: bigint;
}

/**
 * Remaining allowance, clamped at zero. Clamping matters after a plan change:
 * lowering the allowance below what was already used must not yield a negative
 * "remaining" value (the used units are preserved, never erased).
 */
export function remaining(limit: bigint, used: bigint): bigint {
  const value = limit - used;
  return value > 0n ? value : 0n;
}

/**
 * Finds the first rule the request violates, or null if none.
 *
 * The evaluation order is part of the API contract because it decides which
 * rejection reason a client sees when several rules fail at once:
 *   1. account max units per request
 *   2. user max units per request
 *   3. account monthly allowance
 *   4. user monthly allowance
 * Comparisons are strict (`>`), so a request that lands exactly on a limit is
 * accepted.
 */
function firstViolatedRule(input: QuotaInput): QuotaRejection | null {
  const { requestedUnits, accountPlan, userPlan, accountUsed, userUsed } = input;

  if (requestedUnits > accountPlan.maxUnitsPerRequest) {
    return { scope: "ACCOUNT", rule: "MAX_UNITS_PER_REQUEST" };
  }
  if (requestedUnits > userPlan.maxUnitsPerRequest) {
    return { scope: "USER", rule: "MAX_UNITS_PER_REQUEST" };
  }
  if (accountUsed + requestedUnits > accountPlan.monthlyAllowance) {
    return { scope: "ACCOUNT", rule: "MONTHLY_ALLOWANCE" };
  }
  if (userUsed + requestedUnits > userPlan.monthlyAllowance) {
    return { scope: "USER", rule: "MONTHLY_ALLOWANCE" };
  }

  return null;
}

/**
 * Evaluates a consumption request and computes the counters that result.
 * A rejected request never changes the counters.
 */
export function evaluateQuota(input: QuotaInput): QuotaEvaluation {
  const rejection = firstViolatedRule(input);
  const accepted = rejection === null;

  const accountUsedAfter = accepted
    ? input.accountUsed + input.requestedUnits
    : input.accountUsed;
  const userUsedAfter = accepted
    ? input.userUsed + input.requestedUnits
    : input.userUsed;

  return {
    rejection,
    accountUsedAfter,
    accountRemainingAfter: remaining(
      input.accountPlan.monthlyAllowance,
      accountUsedAfter,
    ),
    userUsedAfter,
    userRemainingAfter: remaining(input.userPlan.monthlyAllowance, userUsedAfter),
  };
}
