import {
  Plus,
  Sparkles,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "../../api";
import type { ActivePlan, KnownUser, Plan } from "../../types";
import { formatUnits } from "../../utils/format";
import { errorMessage } from "../../utils/errors";
import { Field } from "../../components/common/Field";
import { PageHeader } from "../../components/common/PageHeader";
import { type ToastState } from "../../components/common/Toast";
import { InlineMessage, InfoBanner, PageLoader, Spinner } from "../../components/common/Feedback";
import { RecentUserInput } from "../../components/RecentUserInput";
import { PlanCard } from "./PlanCard";
import { PlanFormModal } from "./PlanFormModal";

export function PlansPage({ apiKey, accountPlan, knownUsers, onAccountPlanChanged, onKnownUser, notify }: { apiKey: string; accountPlan?: ActivePlan; knownUsers: KnownUser[]; onAccountPlanChanged: (plan: ActivePlan) => void; onKnownUser: (user: KnownUser) => void; notify: (toast: ToastState) => void }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [accountPlanId, setAccountPlanId] = useState(accountPlan?.id ?? "");
  const [assignUserId, setAssignUserId] = useState(knownUsers[0]?.externalUserId ?? "");
  const [assignPlanId, setAssignPlanId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try { setPlans((await api.getPlans(apiKey)).plans); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [apiKey]);

  async function changeAccountPlan() {
    if (!accountPlanId) return;
    setBusy("account"); setError(null);
    try {
      const { account } = await api.changeAccountPlan(apiKey, accountPlanId);
      const usage = await api.getAccountUsage(apiKey);
      onAccountPlanChanged(usage.currentPlan);
      notify({ tone: "success", message: `Account plan changed to ${account.plan.name}. Existing monthly usage was preserved.` });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(null); }
  }

  async function assignUserPlan(event: FormEvent) {
    event.preventDefault();
    if (!assignUserId.trim() || !assignPlanId) { setError("Enter a user identifier and select a USER plan."); return; }
    setBusy("user"); setError(null);
    try {
      const { user } = await api.changeUserPlan(apiKey, assignUserId.trim(), assignPlanId);
      onKnownUser({ id: user.id, externalUserId: user.externalUserId, plan: user.plan });
      notify({ tone: "success", message: `${user.externalUserId} now uses ${user.plan.name}.` });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(null); }
  }

  const accountPlans = plans.filter((plan) => plan.scope === "ACCOUNT");
  const userPlans = plans.filter((plan) => plan.scope === "USER");
  return (
    <>
      <PageHeader eyebrow="Plan management" title="Limits for every level" description="Compare predefined global plans with custom plans owned only by this account." actions={<button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={17} /> New custom plan</button>} />
      <InfoBanner icon={<Sparkles />} title="Plan changes preserve usage">Changing a plan changes the limits applied to future requests. Previously recorded usage is not erased or reset.</InfoBanner>
      {error && <InlineMessage tone="error" action={<button onClick={() => setError(null)}>Dismiss</button>}>{error}</InlineMessage>}
      <section className="assignment-grid">
        <div className="card form-card compact-form">
          <div className="card-heading"><div><span className="eyebrow">Organization limit</span><h2>Change account plan</h2><p>ACCOUNT plans cap all usage across the organization.</p></div></div>
          <Field label="Available ACCOUNT plan" helper="Global predefined plans and custom plans owned by this account are assignable."><select value={accountPlanId} onChange={(event) => setAccountPlanId(event.target.value)}><option value="">Choose an account plan</option>{accountPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {formatUnits(plan.monthlyAllowance)}/month</option>)}</select></Field>
          <button className="button button-primary" onClick={changeAccountPlan} disabled={!accountPlanId || busy === "account"}>{busy === "account" ? <><Spinner /> Applying…</> : "Apply account plan"}</button>
        </div>
        <form className="card form-card compact-form" onSubmit={assignUserPlan}>
          <div className="card-heading"><div><span className="eyebrow">Individual limit</span><h2>Assign a user plan</h2><p>USER plans control one external user without changing the account cap.</p></div></div>
          <div className="inline-fields"><Field label="User identifier" helper="Choose from the eight most recently used identifiers, or enter an exact ID."><RecentUserInput value={assignUserId} onChange={setAssignUserId} knownUsers={knownUsers} placeholder="user_001" /></Field><Field label="USER plan" helper="Only USER-scoped plans can be assigned."><select value={assignPlanId} onChange={(event) => setAssignPlanId(event.target.value)}><option value="">Choose a plan</option>{userPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></Field></div>
          <button className="button button-secondary" disabled={busy === "user"}>{busy === "user" ? <><Spinner /> Assigning…</> : "Assign user plan"}</button>
        </form>
      </section>
      <section className="section-heading"><div><span className="eyebrow">Plan catalog</span><h2>Available plans</h2><p>Predefined plans are shared and read-only. Custom plans are private to this account and editable.</p></div><span className="count-pill">{plans.length} plans</span></section>
      {loading ? <PageLoader label="Loading plan catalog…" /> : <div className="plan-grid">{plans.map((plan) => <PlanCard key={plan.id} plan={plan} current={plan.id === accountPlan?.id} onEdit={() => setEditing(plan)} />)}</div>}
      {createOpen && <PlanFormModal title="Create a custom plan" submitLabel="Create plan" onClose={() => setCreateOpen(false)} onSubmit={async (input) => { await api.createPlan(apiKey, input); setCreateOpen(false); await load(); notify({ tone: "success", message: `${input.name} was created and is available to this account.` }); }} />}
      {editing && !editing.isPredefined && <PlanFormModal title={`Edit ${editing.name}`} submitLabel="Save changes" initial={editing} lockScope onClose={() => setEditing(null)} onSubmit={async (input) => { await api.updatePlan(apiKey, editing.id, { name: input.name, monthlyAllowance: input.monthlyAllowance, maxUnitsPerRequest: input.maxUnitsPerRequest }); setEditing(null); await load(); notify({ tone: "success", message: "Custom plan updated. New limits apply to future quota decisions." }); }} />}
    </>
  );
}
