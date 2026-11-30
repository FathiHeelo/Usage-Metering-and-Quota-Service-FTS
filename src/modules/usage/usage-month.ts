import type { UsageMonthQuery } from "./usage.schema.js";

// Quota accounting is always by UTC calendar month, independent of the server
// time zone. `month_start` is stored as a `YYYY-MM-01` date string.
export function currentUtcMonthStart(): string {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${now.getUTCFullYear()}-${month}-01`;
}

export function resolveMonth(query: UsageMonthQuery): {
  month: string;
  monthStart: string;
} {
  const month = query.month ?? currentUtcMonthStart().slice(0, 7);
  return { month, monthStart: `${month}-01` };
}
