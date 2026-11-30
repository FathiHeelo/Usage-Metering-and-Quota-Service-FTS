import {
  AlertTriangle,
  BookOpen,
} from "lucide-react";
import { type ReactNode } from "react";

export function StatusBadge({ tone, children }: { tone: "success" | "warning" | "danger"; children: ReactNode }) {
  return <span className={`status-badge ${tone}`}><span />{children}</span>;
}

export function InlineMessage({ tone, action, children }: { tone: "error" | "warning" | "info"; action?: ReactNode; children: ReactNode }) {
  return <div className={`inline-message ${tone}`}>{tone === "error" || tone === "warning" ? <AlertTriangle size={18} /> : <BookOpen size={18} />}<span>{children}</span>{action}</div>;
}

export function InfoBanner({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <aside className="info-banner"><div>{icon}</div><p><strong>{title}</strong><span>{children}</span></p></aside>;
}

export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return <div className="empty-state"><div>{icon}</div><h3>{title}</h3><p>{description}</p>{action}</div>;
}

export function PageLoader({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className={`page-loader ${compact ? "compact" : ""}`}><Spinner /><span>{label}</span></div>;
}

export function Spinner() { return <span className="spinner" aria-hidden="true" />; }
