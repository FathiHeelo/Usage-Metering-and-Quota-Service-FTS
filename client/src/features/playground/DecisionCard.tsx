import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import type { ConsumeResult } from "../../types";
import { formatUnits } from "../../utils/format";

export function DecisionCard({ result, onRetry }: { result: ConsumeResult; onRetry: () => void }) {
  const rejectionText = result.rejection
    ? result.rejection.rule === "MAX_UNITS_PER_REQUEST"
      ? `The request exceeded the ${result.rejection.scope?.toLowerCase()} plan's maximum units per request.`
      : `The request would exceed the ${result.rejection.scope?.toLowerCase()} plan's monthly allowance.`
    : "";
  return <div className={`card decision-card ${result.accepted ? "accepted" : "rejected"}`}><div className="decision-status">{result.accepted ? <CheckCircle2 /> : <AlertTriangle />}<div><span>{result.accepted ? "ACCEPTED" : "REJECTED"}</span><h2>{result.accepted ? `${formatUnits(result.units)} units recorded` : "No usage was consumed"}</h2></div></div><p>{result.accepted ? "Both the account and user had enough monthly allowance, and the request fit their per-request limits." : rejectionText}</p><div className="decision-counters"><div><span>Account after</span><strong>{formatUnits(result.account.used)} used</strong><small>{formatUnits(result.account.remaining)} remaining</small></div><div><span>User after</span><strong>{formatUnits(result.user.used)} used</strong><small>{formatUnits(result.user.remaining)} remaining</small></div></div><div className="request-reference"><span>Request ID</span><code>{result.requestId}</code></div><button className="button button-secondary button-wide" onClick={onRetry}><RefreshCw size={16} /> Retry exact request</button><p className="microcopy">The retry reuses the exact request ID, user, and units. The API returns this stored decision without consuming again.</p></div>;
}
