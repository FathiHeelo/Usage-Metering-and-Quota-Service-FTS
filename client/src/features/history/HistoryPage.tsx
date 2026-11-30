import {
  ChevronLeft,
  ChevronRight,
  Clipboard,
  History,
  Search,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "../../api";
import type { HistoryResponse, UsageStatus } from "../../types";
import { errorMessage } from "../../utils/errors";
import { Field } from "../../components/common/Field";
import { PageHeader } from "../../components/common/PageHeader";
import { InlineMessage, InfoBanner, EmptyState, PageLoader } from "../../components/common/Feedback";
import { HistoryTable } from "../../components/HistoryTable";

export function HistoryPage({ apiKey }: { apiKey: string }) {
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<"" | UsageStatus>("");
  const [externalUserId, setExternalUserId] = useState("");
  const [month, setMonth] = useState("");
  const [applied, setApplied] = useState({ status: "", externalUserId: "", month: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const limit = 10;
  async function load() {
    setLoading(true); setError(null);
    try { setHistory(await api.getHistory(apiKey, { page, limit, status: applied.status, externalUserId: applied.externalUserId, month: applied.month })); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [apiKey, page, applied]);
  const pages = history ? Math.max(1, Math.ceil(history.total / history.limit)) : 1;
  function filter(event: FormEvent) { event.preventDefault(); setPage(1); setApplied({ status, externalUserId: externalUserId.trim(), month }); }
  function clear() { setStatus(""); setExternalUserId(""); setMonth(""); setPage(1); setApplied({ status: "", externalUserId: "", month: "" }); }
  return (
    <>
      <PageHeader eyebrow="Audit trail" title="Usage request history" description="Inspect stored decisions and their immutable usage snapshots. Rejected attempts remain visible because they explain why no units were charged." />
      <form className="card filter-bar" onSubmit={filter}><Field label="User identifier" compact><input value={externalUserId} onChange={(event) => setExternalUserId(event.target.value)} placeholder="All users" /></Field><Field label="Decision status" compact><select value={status} onChange={(event) => setStatus(event.target.value as "" | UsageStatus)}><option value="">All statuses</option><option value="ACCEPTED">Accepted</option><option value="REJECTED">Rejected</option></select></Field><Field label="UTC month" compact><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></Field><div className="filter-actions"><button className="button button-primary"><Search size={16} /> Apply filters</button><button type="button" className="button button-ghost" onClick={clear}>Clear</button></div></form>
      {error && <InlineMessage tone="error" action={<button onClick={load}>Retry</button>}>{error}</InlineMessage>}
      <section className="card table-card">
        <div className="card-heading"><div><span className="eyebrow">Decision log</span><h2>{history ? `${history.total} request${history.total === 1 ? "" : "s"}` : "Requests"}</h2><p>Snapshots show counters immediately after each decision, even if plans change later.</p></div></div>
        {loading ? <PageLoader label="Loading request history…" compact /> : history?.items.length ? <><HistoryTable items={history.items} /><div className="pagination"><span>Page {page} of {pages}</span><div><button className="icon-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} aria-label="Previous page"><ChevronLeft /></button><button className="icon-button" disabled={page >= pages} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight /></button></div></div></> : <EmptyState icon={<History />} title="No matching requests" description="Adjust the filters or use the playground to submit a consumption request." />}
      </section>
      <InfoBanner icon={<Clipboard />} title="Why rejected requests are kept">A rejection records the limits and counters that produced the decision. Neither the account counter nor user counter increases when status is REJECTED.</InfoBanner>
    </>
  );
}
