// Response shapes shared by integration tests. These mirror the public API
// contract (BigInt values are serialized as strings), not internal types, so a
// test fails if the contract drifts.

export interface UsageDecision {
  accepted: boolean;
  requestId: string;
  units: string;
  account: { used: string; remaining: string };
  user: { used: string; remaining: string };
  rejection?: {
    scope: "ACCOUNT" | "USER";
    rule: "MONTHLY_ALLOWANCE" | "MAX_UNITS_PER_REQUEST";
  };
}
