import type { HistoryItem } from "../types";
import { formatUnits, formatDate } from "../utils/format";
import { StatusBadge } from "./common/Feedback";

export function HistoryTable({ items, compact = false }: { items: HistoryItem[]; compact?: boolean }) {
  return <div className="responsive-table"><table><thead><tr><th>Status</th><th>Request</th><th>User</th><th>Units</th><th>Decision details</th>{!compact && <th>Counter snapshots</th>}<th>Time</th></tr></thead><tbody>{items.map((item) => <tr key={`${item.requestId}-${item.createdAt}`}><td><StatusBadge tone={item.status === "ACCEPTED" ? "success" : "danger"}>{item.status}</StatusBadge></td><td><code className="table-code">{item.requestId}</code></td><td><strong>{item.externalUserId}</strong></td><td>{formatUnits(item.units)}</td><td>{item.rejection ? <span className="rejection-copy">{item.rejection.scope} · {item.rejection.rule === "MAX_UNITS_PER_REQUEST" ? "Per-request limit" : "Monthly allowance"}</span> : <span className="muted">Usage recorded</span>}</td>{!compact && <td><span className="snapshot-copy">Account {formatUnits(item.account.usedAfter)} used<br />User {formatUnits(item.user.usedAfter)} used</span></td>}<td><span className="muted nowrap">{formatDate(item.createdAt)}</span></td></tr>)}</tbody></table></div>;
}
