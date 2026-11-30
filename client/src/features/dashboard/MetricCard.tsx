import { type ReactNode } from "react";

export function MetricCard({ icon, label, value, hint, accent }: { icon: ReactNode; label: string; value: string; hint: string; accent: string }) {
  return <article className="metric-card"><div className={`metric-icon ${accent}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong><small>{hint}</small></div></article>;
}
