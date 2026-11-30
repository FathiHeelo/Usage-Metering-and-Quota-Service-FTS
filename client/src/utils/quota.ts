import { toNumber } from "./format";

export type QuotaTone = "success" | "warning" | "danger";

/** Percent of the monthly limit used, clamped to 0..100 (0 when unavailable). */
export function usagePercent(
  usage: { used: string; monthlyLimit: string } | null,
): number {
  return usage && toNumber(usage.monthlyLimit) > 0
    ? Math.min(100, (toNumber(usage.used) / toNumber(usage.monthlyLimit)) * 100)
    : 0;
}

/** Visual severity shared by the account and user quota badges. */
export function quotaTone(percent: number): QuotaTone {
  return percent >= 100 ? "danger" : percent >= 80 ? "warning" : "success";
}
