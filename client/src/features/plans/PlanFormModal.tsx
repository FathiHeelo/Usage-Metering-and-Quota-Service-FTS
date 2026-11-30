import { type FormEvent, useState } from "react";
import type { Plan, Scope } from "../../types";
import { errorMessage } from "../../utils/errors";
import { Field } from "../../components/common/Field";
import { Modal } from "../../components/common/Modal";
import { InlineMessage, Spinner } from "../../components/common/Feedback";

export function PlanFormModal({ title, submitLabel, initial, lockScope = false, onClose, onSubmit }: { title: string; submitLabel: string; initial?: Plan; lockScope?: boolean; onClose: () => void; onSubmit: (input: { name: string; scope: Scope; monthlyAllowance: number; maxUnitsPerRequest: number }) => Promise<void> }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [scope, setScope] = useState<Scope>(initial?.scope ?? "USER");
  const [monthly, setMonthly] = useState(initial?.monthlyAllowance ?? "5000");
  const [maxRequest, setMaxRequest] = useState(initial?.maxUnitsPerRequest ?? "100");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(null);
    const monthlyValue = Number(monthly); const requestValue = Number(maxRequest);
    if (!name.trim()) { setError("Plan name cannot be empty."); return; }
    if (!Number.isSafeInteger(monthlyValue) || monthlyValue < 0 || !Number.isSafeInteger(requestValue) || requestValue < 0) { setError("Limits must be non-negative whole numbers."); return; }
    setLoading(true);
    try { await onSubmit({ name: name.trim(), scope, monthlyAllowance: monthlyValue, maxUnitsPerRequest: requestValue }); }
    catch (cause) { setError(errorMessage(cause)); setLoading(false); }
  }
  return <Modal title={title} onClose={onClose}><form onSubmit={submit} className="stack-lg"><Field label="Plan name" helper="Unique inside this account and scope. Use a name your team will recognize."><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Growth" autoFocus /></Field><Field label="Plan scope" helper="ACCOUNT limits the whole organization. USER limits one individual."><select value={scope} onChange={(event) => setScope(event.target.value as Scope)} disabled={lockScope}><option value="USER">USER — individual allowance</option><option value="ACCOUNT">ACCOUNT — organization allowance</option></select></Field><div className="inline-fields"><Field label="Monthly allowance" helper="Maximum units available during one UTC calendar month."><input type="number" min="0" step="1" value={monthly} onChange={(event) => setMonthly(event.target.value)} /></Field><Field label="Maximum units per request" helper="Largest single consumption request that can be accepted."><input type="number" min="0" step="1" value={maxRequest} onChange={(event) => setMaxRequest(event.target.value)} /></Field></div>{error && <InlineMessage tone="error">{error}</InlineMessage>}<div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={loading}>{loading ? <><Spinner /> Saving…</> : submitLabel}</button></div></form></Modal>;
}
