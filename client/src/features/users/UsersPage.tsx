import {
  ChevronRight,
  CircleGauge,
  Plus,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "../../api";
import type { KnownUser, Plan, UserUsage } from "../../types";
import { formatUnits, humanMonth } from "../../utils/format";
import { usagePercent, quotaTone } from "../../utils/quota";
import { errorMessage } from "../../utils/errors";
import { Field } from "../../components/common/Field";
import { PageHeader } from "../../components/common/PageHeader";
import { type ToastState } from "../../components/common/Toast";
import { StatusBadge, InlineMessage, InfoBanner, EmptyState, PageLoader, Spinner } from "../../components/common/Feedback";

export function UsersPage({ apiKey, knownUsers, onKnownUser, notify }: { apiKey: string; knownUsers: KnownUser[]; onKnownUser: (user: KnownUser) => void; notify: (toast: ToastState) => void }) {
  const [newId, setNewId] = useState("");
  const [lookupId, setLookupId] = useState("");
  const [selectedId, setSelectedId] = useState(knownUsers[0]?.externalUserId ?? "");
  const [usage, setUsage] = useState<UserUsage | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getPlans(apiKey).then((result) => setPlans(result.plans)).catch((cause) => setError(errorMessage(cause)));
  }, [apiKey]);

  useEffect(() => {
    if (!selectedId) { setUsage(null); return; }
    setBusy("usage"); setError(null);
    api.getUserUsage(apiKey, selectedId)
      .then((result) => {
        setUsage(result);
        const known = knownUsers.find((user) => user.externalUserId === selectedId);
        onKnownUser({
          ...known,
          externalUserId: selectedId,
          plan: { id: result.currentPlan.id, name: result.currentPlan.name },
        });
        setSelectedPlanId(result.currentPlan.id);
      })
      .catch((cause) => setError(errorMessage(cause)))
      .finally(() => setBusy(null));
  }, [apiKey, selectedId, plans.length]);

  async function createUser(event: FormEvent) {
    event.preventDefault(); setError(null);
    if (!newId.trim()) { setError("Enter the identifier your product uses for this user."); return; }
    setBusy("create");
    try {
      const { user } = await api.createUser(apiKey, newId.trim());
      onKnownUser({ id: user.id, externalUserId: user.externalUserId, plan: user.plan });
      setSelectedId(user.externalUserId); setNewId("");
      notify({ tone: "success", message: `${user.externalUserId} was created on the ${user.plan.name} plan.` });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(null); }
  }

  async function lookup(event: FormEvent) {
    event.preventDefault();
    if (!lookupId.trim()) { setError("Enter a user identifier to look up."); return; }
    setSelectedId(lookupId.trim()); setLookupId("");
  }

  async function changePlan() {
    if (!selectedId || !selectedPlanId) return;
    setBusy("plan"); setError(null);
    try {
      const { user } = await api.changeUserPlan(apiKey, selectedId, selectedPlanId);
      onKnownUser({ id: user.id, externalUserId: user.externalUserId, plan: user.plan });
      const updatedUsage = await api.getUserUsage(apiKey, selectedId);
      setUsage(updatedUsage);
      notify({ tone: "success", message: `${selectedId} now uses the ${user.plan.name} plan. Existing usage was preserved.` });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(null); }
  }

  const selectedKnown = knownUsers.find((user) => user.externalUserId === selectedId);
  const userPlans = plans.filter((plan) => plan.scope === "USER");
  const percent = usagePercent(usage);

  return (
    <>
      <PageHeader eyebrow="User management" title="Users and individual quotas" description="Register product users under this account, inspect their monthly usage, and assign an accessible USER plan." />
      <InfoBanner icon={<ShieldCheck />} title="Account ownership is automatic">The API key determines the account. User forms never accept an account ID, so one tenant cannot create or inspect another tenant's users.</InfoBanner>
      {error && <InlineMessage tone="error" action={<button onClick={() => setError(null)}>Dismiss</button>}>{error}</InlineMessage>}
      <section className="split-grid">
        <form className="card form-card" aria-label="Create user" onSubmit={createUser}>
          <div className="card-heading"><div className="heading-icon blue"><Plus /></div><div><h2>Create a user</h2><p>New users start on the predefined Basic USER plan.</p></div></div>
          <Field label="External user identifier" helper="The stable ID your application already uses, such as user_001. It must be unique inside this account."><input value={newId} onChange={(event) => setNewId(event.target.value)} placeholder="user_001" /></Field>
          <button className="button button-primary" disabled={busy === "create"}>{busy === "create" ? <><Spinner /> Creating…</> : <><Plus size={17} /> Create user</>}</button>
        </form>
        <form className="card form-card" aria-label="Find user" onSubmit={lookup}>
          <div className="card-heading"><div className="heading-icon violet"><Search /></div><div><h2>Find a user</h2><p>Look up current usage with an exact external identifier.</p></div></div>
          <Field label="External user identifier" helper="The service intentionally does not expose cross-account search or a global user directory."><input value={lookupId} onChange={(event) => setLookupId(event.target.value)} placeholder="user_001" /></Field>
          <button className="button button-secondary"><Search size={17} /> View usage</button>
        </form>
      </section>
      <section className="card table-card">
        <div className="card-heading"><div><span className="eyebrow">Browser workspace</span><h2>Recently used identifiers</h2><p>These shortcuts come only from users created or looked up in this browser session; usage is always fetched live.</p></div></div>
        {knownUsers.length ? <div className="user-chips">{knownUsers.map((user) => <button key={user.externalUserId} className={selectedId === user.externalUserId ? "user-chip active" : "user-chip"} onClick={() => setSelectedId(user.externalUserId)}><span className="avatar avatar-small">{user.externalUserId.slice(0, 2).toUpperCase()}</span><span><strong>{user.externalUserId}</strong><small>{user.plan?.name ?? "Plan resolved from live usage"}</small></span><ChevronRight size={16} /></button>)}</div> : <EmptyState icon={<Users />} title="No users in this session" description="Create a user or look one up by its external identifier." />}
      </section>
      {selectedId && (
        <section className="card user-detail-card">
          <div className="card-heading"><div><span className="eyebrow">User detail</span><h2>{selectedId}</h2><p>Monthly user quota for {usage ? humanMonth(usage.month) : "the current UTC month"}.</p></div><StatusBadge tone={quotaTone(percent)}>{percent >= 100 ? "Exhausted" : percent >= 80 ? "Approaching limit" : "Healthy"}</StatusBadge></div>
          {busy === "usage" ? <PageLoader label="Loading user usage…" compact /> : usage && <div className="user-detail-grid"><div className="quota-summary"><div className="progress-track"><span style={{ width: `${percent}%` }} /></div><div className="summary-numbers"><div><span>Used</span><strong>{formatUnits(usage.used)}</strong></div><div><span>Remaining</span><strong>{formatUnits(usage.remaining)}</strong></div><div><span>Monthly limit</span><strong>{formatUnits(usage.monthlyLimit)}</strong></div></div></div><div className="plan-control"><Field label={`Current user plan: ${usage.currentPlan.name}`} helper={`${formatUnits(usage.currentPlan.monthlyAllowance)} units/month · ${formatUnits(usage.currentPlan.maxUnitsPerRequest)} max/request. Changing the plan preserves consumed units.`}><select value={selectedPlanId || usage.currentPlan.id || selectedKnown?.plan?.id || ""} onChange={(event) => setSelectedPlanId(event.target.value)}><option value="">Choose a USER plan</option>{userPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {formatUnits(plan.monthlyAllowance)}/month</option>)}</select></Field><button className="button button-primary" onClick={changePlan} disabled={!selectedPlanId || busy === "plan"}>{busy === "plan" ? <><Spinner /> Updating…</> : "Apply plan"}</button></div></div>}
        </section>
      )}
      <InfoBanner icon={<CircleGauge />} title="Account quota vs. user quota">Account quota caps total organization usage. User quota caps one individual. A request is accepted only when both have enough allowance and both per-request limits permit it.</InfoBanner>
    </>
  );
}
