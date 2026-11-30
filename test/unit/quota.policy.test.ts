import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  evaluateQuota,
  remaining,
  type PlanLimits,
  type QuotaInput,
} from "../../src/modules/usage/quota.policy.js";

// Pure unit tests: no database, no HTTP, no Fastify.

function plan(monthlyAllowance: bigint, maxUnitsPerRequest: bigint): PlanLimits {
  return { monthlyAllowance, maxUnitsPerRequest };
}

function input(overrides: Partial<QuotaInput> = {}): QuotaInput {
  return {
    requestedUnits: 10n,
    accountPlan: plan(1_000n, 100n),
    userPlan: plan(500n, 50n),
    accountUsed: 0n,
    userUsed: 0n,
    ...overrides,
  };
}

describe("remaining", () => {
  test("returns limit minus used", () => {
    assert.equal(remaining(100n, 40n), 60n);
  });

  test("is zero when exactly exhausted", () => {
    assert.equal(remaining(100n, 100n), 0n);
  });

  test("clamps to zero when used exceeds the limit (plan lowered after usage)", () => {
    assert.equal(remaining(100n, 250n), 0n);
  });
});

describe("evaluateQuota: acceptance", () => {
  test("accepts a request that fits every limit and increments both counters", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 10n, accountUsed: 100n, userUsed: 20n }),
    );

    assert.equal(result.rejection, null);
    assert.equal(result.accountUsedAfter, 110n);
    assert.equal(result.userUsedAfter, 30n);
    assert.equal(result.accountRemainingAfter, 890n);
    assert.equal(result.userRemainingAfter, 470n);
  });

  test("accepts a request exactly equal to the account per-request limit", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 100n, userPlan: plan(10_000n, 1_000n) }),
    );
    assert.equal(result.rejection, null);
  });

  test("accepts a request exactly equal to the user per-request limit", () => {
    const result = evaluateQuota(input({ requestedUnits: 50n }));
    assert.equal(result.rejection, null);
  });

  test("accepts a request that lands exactly on the account monthly allowance", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 10n, accountUsed: 990n }),
    );
    assert.equal(result.rejection, null);
    assert.equal(result.accountUsedAfter, 1_000n);
    assert.equal(result.accountRemainingAfter, 0n);
  });

  test("accepts a request that lands exactly on the user monthly allowance", () => {
    const result = evaluateQuota(input({ requestedUnits: 10n, userUsed: 490n }));
    assert.equal(result.rejection, null);
    assert.equal(result.userUsedAfter, 500n);
    assert.equal(result.userRemainingAfter, 0n);
  });
});

describe("evaluateQuota: individual rejection rules", () => {
  test("rejects when units exceed the account per-request limit", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 101n, userPlan: plan(10_000n, 1_000n) }),
    );
    assert.deepEqual(result.rejection, {
      scope: "ACCOUNT",
      rule: "MAX_UNITS_PER_REQUEST",
    });
  });

  test("rejects when units exceed the user per-request limit", () => {
    const result = evaluateQuota(input({ requestedUnits: 51n }));
    assert.deepEqual(result.rejection, {
      scope: "USER",
      rule: "MAX_UNITS_PER_REQUEST",
    });
  });

  test("rejects one unit over the account monthly allowance", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 11n, accountUsed: 990n }),
    );
    assert.deepEqual(result.rejection, {
      scope: "ACCOUNT",
      rule: "MONTHLY_ALLOWANCE",
    });
  });

  test("rejects one unit over the user monthly allowance", () => {
    const result = evaluateQuota(input({ requestedUnits: 11n, userUsed: 490n }));
    assert.deepEqual(result.rejection, {
      scope: "USER",
      rule: "MONTHLY_ALLOWANCE",
    });
  });
});

describe("evaluateQuota: rule order (first violated rule wins)", () => {
  // Every rule is violated at once; removing violations one by one must walk
  // the documented order: account max, user max, account monthly, user monthly.
  const allViolated = (): QuotaInput =>
    input({
      requestedUnits: 200n,
      accountPlan: plan(100n, 150n),
      userPlan: plan(100n, 150n),
      accountUsed: 90n,
      userUsed: 90n,
    });

  test("account max-per-request beats everything else", () => {
    assert.deepEqual(evaluateQuota(allViolated()).rejection, {
      scope: "ACCOUNT",
      rule: "MAX_UNITS_PER_REQUEST",
    });
  });

  test("user max-per-request wins when the account max is satisfied", () => {
    const result = evaluateQuota({
      ...allViolated(),
      accountPlan: plan(100n, 500n),
    });
    assert.deepEqual(result.rejection, {
      scope: "USER",
      rule: "MAX_UNITS_PER_REQUEST",
    });
  });

  test("account monthly wins when both per-request limits are satisfied", () => {
    const result = evaluateQuota({
      ...allViolated(),
      accountPlan: plan(100n, 500n),
      userPlan: plan(100n, 500n),
    });
    assert.deepEqual(result.rejection, {
      scope: "ACCOUNT",
      rule: "MONTHLY_ALLOWANCE",
    });
  });

  test("user monthly is reported only when it is the only violated rule", () => {
    const result = evaluateQuota({
      ...allViolated(),
      accountPlan: plan(10_000n, 500n),
      userPlan: plan(100n, 500n),
    });
    assert.deepEqual(result.rejection, {
      scope: "USER",
      rule: "MONTHLY_ALLOWANCE",
    });
  });
});

describe("evaluateQuota: rejected requests", () => {
  test("never change either counter", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 101n, accountUsed: 300n, userUsed: 40n }),
    );

    assert.notEqual(result.rejection, null);
    assert.equal(result.accountUsedAfter, 300n);
    assert.equal(result.userUsedAfter, 40n);
    assert.equal(result.accountRemainingAfter, 700n);
    assert.equal(result.userRemainingAfter, 460n);
  });
});

describe("evaluateQuota: edge cases", () => {
  test("clamps remaining to zero when usage already exceeds a lowered allowance", () => {
    const result = evaluateQuota(
      input({
        requestedUnits: 1n,
        accountPlan: plan(100n, 100n),
        userPlan: plan(100n, 100n),
        accountUsed: 250n,
        userUsed: 250n,
      }),
    );

    assert.deepEqual(result.rejection, {
      scope: "ACCOUNT",
      rule: "MONTHLY_ALLOWANCE",
    });
    assert.equal(result.accountUsedAfter, 250n);
    assert.equal(result.accountRemainingAfter, 0n);
    assert.equal(result.userRemainingAfter, 0n);
  });

  test("a zero per-request limit rejects every request", () => {
    const result = evaluateQuota(
      input({ requestedUnits: 1n, accountPlan: plan(1_000n, 0n) }),
    );
    assert.deepEqual(result.rejection, {
      scope: "ACCOUNT",
      rule: "MAX_UNITS_PER_REQUEST",
    });
  });

  test("a zero monthly allowance rejects every request on that scope", () => {
    const result = evaluateQuota(input({ userPlan: plan(0n, 50n) }));
    assert.deepEqual(result.rejection, {
      scope: "USER",
      rule: "MONTHLY_ALLOWANCE",
    });
  });

  test("keeps exact BigInt precision beyond Number.MAX_SAFE_INTEGER", () => {
    const big = BigInt(Number.MAX_SAFE_INTEGER) * 10n; // 90071992547409910
    const result = evaluateQuota({
      requestedUnits: 1n,
      accountPlan: plan(big, big),
      userPlan: plan(big, big),
      accountUsed: big - 1n,
      userUsed: big - 1n,
    });

    assert.equal(result.rejection, null);
    assert.equal(result.accountUsedAfter, big);
    assert.equal(result.accountRemainingAfter, 0n);
    assert.equal(result.userUsedAfter, big);

    // One more unit must be rejected exactly at the boundary. With plain
    // Number arithmetic these two values would be indistinguishable.
    const overflow = evaluateQuota({
      requestedUnits: 1n,
      accountPlan: plan(big, big),
      userPlan: plan(big, big),
      accountUsed: big,
      userUsed: big,
    });
    assert.deepEqual(overflow.rejection, {
      scope: "ACCOUNT",
      rule: "MONTHLY_ALLOWANCE",
    });
  });
});
