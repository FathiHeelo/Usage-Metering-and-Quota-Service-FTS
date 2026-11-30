import {
  Database,
  LockKeyhole,
  Pencil,
  Users,
} from "lucide-react";
import type { Plan } from "../../types";
import { formatUnits } from "../../utils/format";

export function PlanCard({ plan, current, onEdit }: { plan: Plan; current: boolean; onEdit: () => void }) {
  return <article className={`plan-card ${current ? "current" : ""}`}><div className="plan-card-top"><span className={`scope-icon ${plan.scope.toLowerCase()}`}>{plan.scope === "ACCOUNT" ? <Database /> : <Users />}</span><div className="badge-row"><span className={`badge ${plan.scope === "ACCOUNT" ? "badge-blue" : "badge-violet"}`}>{plan.scope}</span><span className="badge badge-neutral">{plan.isPredefined ? "Predefined" : "Custom"}</span>{current && <span className="badge badge-green">Current</span>}</div></div><h3>{plan.name}</h3><p>{plan.scope === "ACCOUNT" ? "Shared organization quota" : "Individual user quota"}</p><div className="plan-limits"><div><span>Monthly allowance</span><strong>{formatUnits(plan.monthlyAllowance)}</strong></div><div><span>Max per request</span><strong>{formatUnits(plan.maxUnitsPerRequest)}</strong></div></div>{plan.isPredefined ? <div className="readonly-note"><LockKeyhole size={14} /> Global, read-only plan</div> : <button className="button button-secondary button-wide" onClick={onEdit}><Pencil size={15} /> Edit custom plan</button>}</article>;
}
