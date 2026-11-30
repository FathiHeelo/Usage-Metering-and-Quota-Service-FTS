import {
  ArrowRight,
  BookOpen,
  Gauge,
  History,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "../../api";
import { errorMessage } from "../../utils/errors";
import { Field } from "../../components/common/Field";
import { InlineMessage, Spinner } from "../../components/common/Feedback";

export function Onboarding({
  onConnect,
  onCreated,
}: {
  onConnect: (apiKey: string) => Promise<void>;
  onCreated: (apiKey: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"create" | "connect">("create");
  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "create") {
        if (!name.trim()) throw new Error("Enter a name for the demo account.");
        const result = await api.createAccount(name.trim());
        await onCreated(result.apiKey);
      } else {
        if (!apiKey.trim()) throw new Error("Paste an API key to connect.");
        await onConnect(apiKey.trim());
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="onboarding">
      <section className="onboarding-story">
        <div className="brand brand-light">
          <span className="brand-mark"><Gauge size={22} /></span>
          <span>Quota Console</span>
        </div>
        <div className="story-copy">
          <span className="eyebrow eyebrow-light"><Sparkles size={14} /> Interactive API demo</span>
          <h1>Usage limits that stay correct under pressure.</h1>
          <p>
            Explore account and user quotas, plan changes, idempotent requests, and
            decision history through the real metering API.
          </p>
          <div className="story-points">
            <div><ShieldCheck /><span><strong>Tenant-safe</strong>Every request is scoped by the API key.</span></div>
            <div><Zap /><span><strong>Concurrency-ready</strong>Atomic decisions protect monthly allowances.</span></div>
            <div><History /><span><strong>Auditable</strong>Accepted and rejected attempts keep snapshots.</span></div>
          </div>
        </div>
        <div className="story-footnote">
          <LockKeyhole size={16} /> Local demonstration environment · API keys stay in this browser session
        </div>
      </section>
      <section className="onboarding-panel">
        <div className="onboarding-card">
          <div className="mobile-brand brand">
            <span className="brand-mark"><Gauge size={22} /></span><span>Quota Console</span>
          </div>
          <span className="eyebrow">Get started</span>
          <h2>{mode === "create" ? "Create a demo account" : "Connect an account"}</h2>
          <p className="lede">
            {mode === "create"
              ? "Start on the predefined Starter account plan and receive an API key for this demo."
              : "Use an API key previously returned by the account creation endpoint."}
          </p>
          <div className="segmented" role="tablist" aria-label="Connection method">
            <button className={mode === "create" ? "active" : ""} onClick={() => { setMode("create"); setError(null); }} type="button">New account</button>
            <button className={mode === "connect" ? "active" : ""} onClick={() => { setMode("connect"); setError(null); }} type="button">Existing key</button>
          </div>
          <form onSubmit={submit} className="stack-lg">
            {mode === "create" ? (
              <Field label="Account name" helper="A recognizable organization or application name, such as Northstar Docs.">
                <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Northstar Docs" autoFocus />
              </Field>
            ) : (
              <Field label="API key" helper="Sent only in the X-API-Key header. It is never placed in a URL or console log.">
                <div className="input-with-icon"><KeyRound size={18} /><input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="uq_live_••••••••••••" autoComplete="off" autoFocus /></div>
              </Field>
            )}
            {error && <InlineMessage tone="error">{error}</InlineMessage>}
            <button className="button button-primary button-wide" disabled={loading}>
              {loading ? <><Spinner /> Connecting…</> : <>{mode === "create" ? "Create account" : "Connect securely"}<ArrowRight size={18} /></>}
            </button>
          </form>
          <div className="demo-note">
            <BookOpen size={18} />
            <p><strong>Built for evaluation.</strong> This convenient API-key entry flow is intentionally local and is not presented as production identity management.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
