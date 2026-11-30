import {
  Activity,
  ArrowRight,
  CalendarDays,
  CircleGauge,
  Database,
  History,
  Sparkles,
  Zap,
} from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { api } from "../../api";
import type { Account, AccountUsage, ActivePlan, HistoryItem, Page } from "../../types";
import { formatUnits, humanMonth } from "../../utils/format";
import { usagePercent, quotaTone } from "../../utils/quota";
import { errorMessage } from "../../utils/errors";
import { PageHeader } from "../../components/common/PageHeader";
import { StatusBadge, InlineMessage, EmptyState, PageLoader } from "../../components/common/Feedback";
import { HistoryTable } from "../../components/HistoryTable";
import { MetricCard } from "./MetricCard";

export function DashboardPage({
  apiKey,
  account,
  accountPlan,
  refreshVersion,
  onNavigate,
}: {
  apiKey: string;
  account: Account;
  accountPlan?: ActivePlan;
  refreshVersion: number;
  onNavigate: (page: Page) => void;
}) {
  const [usage, setUsage] = useState<AccountUsage | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const [usageResult, historyResult] = await Promise.all([
        api.getAccountUsage(apiKey),
        api.getHistory(apiKey, { page: 1, limit: 5 }),
      ]);
      setUsage(usageResult); setHistory(historyResult.items);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, [apiKey, refreshVersion]);

  const plan = usage?.currentPlan ?? accountPlan;
  const percent = usagePercent(usage);
  const tone = quotaTone(percent);
  const healthLabel = { danger: "Quota exhausted", warning: "Approaching quota", success: "Healthy usage" }[tone];

  if (loading && !usage) return <PageLoader label="Loading your quota overview…" />;
  return (
    <>
      <PageHeader eyebrow="Workspace overview" title={`Good to see you, ${account.name}`} description="Monitor this month's account quota and the latest decisions made by the metering service." actions={<button className="button button-primary" onClick={() => onNavigate("playground")}><Zap size={17} /> Consume units</button>} />
      {error && <InlineMessage tone="error" action={<button onClick={load}>Retry</button>}>{error}</InlineMessage>}
      {usage && (
        <>
          <section className="metric-grid">
            <MetricCard icon={<CircleGauge />} label="Monthly allowance" value={formatUnits(usage.monthlyLimit)} hint="Maximum account units this UTC month" accent="blue" />
            <MetricCard icon={<Activity />} label="Used units" value={formatUnits(usage.used)} hint={`${percent.toFixed(1)}% of the account allowance`} accent="violet" />
            <MetricCard icon={<Sparkles />} label="Remaining units" value={formatUnits(usage.remaining)} hint="Available before account-level rejection" accent="green" />
            <MetricCard icon={<Zap />} label="Max per request" value={plan ? formatUnits(plan.maxUnitsPerRequest) : "—"} hint={plan ? `Applied by ${plan.name}` : "Current plan is unavailable"} accent="amber" />
          </section>
          <section className="dashboard-grid">
            <div className="card quota-card">
              <div className="card-heading"><div><span className="eyebrow">Account quota</span><h2>{humanMonth(usage.month)}</h2></div><StatusBadge tone={tone}>{healthLabel}</StatusBadge></div>
              <div className="quota-visual">
                <div className="usage-ring" style={{ "--progress": `${percent * 3.6}deg` } as CSSProperties}><div><strong>{Math.round(percent)}%</strong><span>used</span></div></div>
                <div className="quota-breakdown">
                  <div><span>Current plan</span><strong>{plan?.name ?? accountPlan?.name ?? "Active account plan"}</strong></div>
                  <div><span>Consumed</span><strong>{formatUnits(usage.used)} units</strong></div>
                  <div><span>Still available</span><strong>{formatUnits(usage.remaining)} units</strong></div>
                </div>
              </div>
              <div className="progress-track" aria-label={`${percent.toFixed(1)} percent used`}><span style={{ width: `${percent}%` }} /></div>
              <p className="card-note"><CalendarDays size={16} /> Quotas reset by UTC calendar month. Changing plans changes future limits but never erases recorded usage.</p>
            </div>
            <div className="card explain-card">
              <div className="explain-icon"><Database /></div>
              <span className="eyebrow">Two-level protection</span>
              <h2>Every request checks two budgets.</h2>
              <p>An accepted request must fit both the organization's account plan and the individual user's plan.</p>
              <div className="rule-flow"><span>Account quota</span><ArrowRight /><span>User quota</span><ArrowRight /><strong>Decision</strong></div>
              <button className="text-button" onClick={() => onNavigate("plans")}>Explore plan rules <ArrowRight size={15} /></button>
            </div>
          </section>
        </>
      )}
      <section className="card table-card">
        <div className="card-heading"><div><span className="eyebrow">Latest decisions</span><h2>Recent consumption activity</h2><p>Rejected attempts are recorded for auditability but do not increase usage.</p></div><button className="button button-secondary" onClick={() => onNavigate("history")}>View history <ArrowRight size={16} /></button></div>
        {history.length ? <HistoryTable items={history} compact /> : <EmptyState icon={<History />} title="No usage requests yet" description="Create a user, then use the playground to submit the first real quota decision." action={<button className="button button-primary" onClick={() => onNavigate("playground")}>Open playground</button>} />}
      </section>
    </>
  );
}
