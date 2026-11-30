import {
  AlertTriangle,
  CheckCircle2,
  CircleGauge,
  RefreshCw,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../api";
import type { AccountUsage, ActivePlan, ConsumeInput, ConsumeResult, KnownUser, UserUsage } from "../../types";
import { toNumber, formatUnits } from "../../utils/format";
import { errorMessage } from "../../utils/errors";
import { Field } from "../../components/common/Field";
import { PageHeader } from "../../components/common/PageHeader";
import { type ToastState } from "../../components/common/Toast";
import { InlineMessage, Spinner } from "../../components/common/Feedback";
import { RecentUserInput } from "../../components/RecentUserInput";
import { DecisionCard } from "./DecisionCard";

function newRequestId(): string {
  const suffix = crypto.randomUUID().slice(0, 8);
  return `demo_${Date.now()}_${suffix}`;
}

export function PlaygroundPage({ apiKey, accountPlan, knownUsers, notify, onUsageChanged }: { apiKey: string; accountPlan?: ActivePlan; knownUsers: KnownUser[]; notify: (toast: ToastState) => void; onUsageChanged: () => void }) {
  const [userId, setUserId] = useState(knownUsers[0]?.externalUserId ?? "");
  const [units, setUnits] = useState("10");
  const [requestId, setRequestId] = useState(newRequestId);
  const [accountUsage, setAccountUsage] = useState<AccountUsage | null>(null);
  const [userUsage, setUserUsage] = useState<UserUsage | null>(null);
  const [result, setResult] = useState<ConsumeResult | null>(null);
  const [lastSubmission, setLastSubmission] = useState<ConsumeInput | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadContext(targetUser = userId) {
    try {
      const accountResult = await api.getAccountUsage(apiKey);
      setAccountUsage(accountResult);
      if (targetUser.trim()) setUserUsage(await api.getUserUsage(apiKey, targetUser.trim()));
      else setUserUsage(null);
    } catch (cause) {
      if (targetUser.trim()) setError(errorMessage(cause));
    }
  }
  useEffect(() => { void loadContext(); }, [apiKey]);

  async function submit(input?: ConsumeInput) {
    setError(null); setResult(null);
    const requested = input ?? { userId: userId.trim(), units: Number(units), requestId: requestId.trim() };
    if (!requested.userId) { setError("Choose or enter a user identifier."); return; }
    if (!Number.isSafeInteger(requested.units) || requested.units <= 0) { setError("Units must be a positive whole number."); return; }
    if (!requested.requestId) { setError("Create a unique request ID before submitting."); return; }
    setLoading(true);
    try {
      const decision = await api.consume(apiKey, requested);
      setResult(decision); setLastSubmission(requested);
      setUserId(requested.userId); setUnits(String(requested.units)); setRequestId(requested.requestId);
      await loadContext(requested.userId); onUsageChanged();
      notify({ tone: decision.accepted ? "success" : "info", message: decision.accepted ? `${decision.units} units were recorded.` : "The request was rejected and no usage was added." });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }

  const activeAccountPlan = accountUsage?.currentPlan ?? accountPlan;
  const activeUserPlan = userUsage?.currentPlan;
  const requestLimit = Math.min(
    activeAccountPlan ? toNumber(activeAccountPlan.maxUnitsPerRequest) : Number.MAX_SAFE_INTEGER,
    activeUserPlan ? toNumber(activeUserPlan.maxUnitsPerRequest) : Number.MAX_SAFE_INTEGER,
  );
  const remainingLimit = Math.min(
    accountUsage ? toNumber(accountUsage.remaining) : Number.MAX_SAFE_INTEGER,
    userUsage ? toNumber(userUsage.remaining) : Number.MAX_SAFE_INTEGER,
  );
  const monthlyPreset = Number.isFinite(requestLimit) && remainingLimit + 1 <= requestLimit ? remainingLimit + 1 : null;

  function applyPreset(kind: "valid" | "request" | "monthly") {
    setResult(null); setError(null); setRequestId(newRequestId());
    if (kind === "valid") {
      const valid = Math.min(10, requestLimit, remainingLimit);
      if (!Number.isFinite(valid) || valid < 1) { setError("No units are currently available for a valid request."); return; }
      setUnits(String(valid));
    } else if (kind === "request") {
      if (!Number.isFinite(requestLimit)) { setError("Look up a user first so the real request limits are available."); return; }
      setUnits(String(requestLimit + 1));
    } else {
      if (monthlyPreset === null) { setError("A one-request monthly-limit example is not possible with the current remaining allowance and per-request limits."); return; }
      setUnits(String(monthlyPreset));
    }
  }

  return (
    <>
      <PageHeader eyebrow="Interactive API" title="Usage playground" description="Send real consumption requests and see exactly how account limits, user limits, and idempotency shape the decision." />
      <section className="playground-layout">
        <div className="card playground-form">
          <div className="card-heading"><div><span className="eyebrow">POST /usage/consume</span><h2>Simulate product usage</h2><p>Nothing is consumed until you explicitly submit this form.</p></div><span className="live-pill"><span /> Live API</span></div>
          <div className="preset-row"><span>Helpful presets</span><button onClick={() => applyPreset("valid")} type="button"><CheckCircle2 size={15} /> Valid consumption</button><button onClick={() => applyPreset("request")} type="button"><AlertTriangle size={15} /> Exceed per-request</button><button onClick={() => applyPreset("monthly")} type="button"><CircleGauge size={15} /> Exceed monthly</button></div>
          <div className="stack-lg">
            <Field label="User identifier" helper="Choose from the eight most recently used identifiers, or enter an exact ID. Both user and account quotas will be checked."><RecentUserInput value={userId} onChange={(next) => { setUserId(next); setUserUsage(null); }} onSelect={(next) => void loadContext(next)} onBlur={() => { if (userId.trim()) void loadContext(userId); }} knownUsers={knownUsers} placeholder="user_001" /></Field>
            <Field label="Number of units" helper="A positive whole number representing the metered work for this request."><input type="number" min="1" step="1" value={units} onChange={(event) => setUnits(event.target.value)} /></Field>
            <Field label="Unique request ID" helper="An idempotency key. Retrying the same ID with the same user and units returns the original decision without charging twice."><div className="input-action"><input value={requestId} onChange={(event) => setRequestId(event.target.value)} /><button type="button" onClick={() => setRequestId(newRequestId())} title="Generate a new request ID"><RefreshCw size={17} /></button></div></Field>
            {error && <InlineMessage tone="error">{error}</InlineMessage>}
            <button className="button button-primary button-large button-wide" onClick={() => void submit()} disabled={loading}>{loading ? <><Spinner /> Evaluating quotas…</> : <><Zap size={19} /> Consume units</>}</button>
            {lastSubmission && <button className="button button-secondary button-wide" onClick={() => void submit(lastSubmission)} disabled={loading}><RefreshCw size={17} /> Retry same request</button>}
          </div>
        </div>
        <div className="playground-side">
          <div className="card context-card"><span className="eyebrow">Live quota context</span><h2>Limits used by the API</h2><div className="context-list"><div><span>Account remaining</span><strong>{accountUsage ? formatUnits(accountUsage.remaining) : "—"}</strong><small>{activeAccountPlan?.name ?? "Current account plan"}</small></div><div><span>User remaining</span><strong>{userUsage ? formatUnits(userUsage.remaining) : "—"}</strong><small>{activeUserPlan?.name ?? (userId ? "Look up user to resolve" : "Choose a user")}</small></div><div><span>Effective request ceiling</span><strong>{Number.isFinite(requestLimit) ? formatUnits(requestLimit) : "—"}</strong><small>The lower of account and user caps</small></div></div><button className="text-button" onClick={() => void loadContext()}><RefreshCw size={14} /> Refresh live limits</button></div>
          {result ? <DecisionCard result={result} onRetry={() => lastSubmission && void submit(lastSubmission)} /> : <div className="card decision-placeholder"><div className="placeholder-orbit"><Zap /></div><h2>Your decision will appear here</h2><p>The response will clearly show accepted or rejected status, the reason, and account/user counters after the decision.</p></div>}
        </div>
      </section>
    </>
  );
}
