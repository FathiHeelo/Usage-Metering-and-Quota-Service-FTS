import { type ReactNode } from "react";

export function Field({ label, helper, compact = false, children }: { label: string; helper?: string; compact?: boolean; children: ReactNode }) {
  return <label className={`field ${compact ? "field-compact" : ""}`}><span>{label}</span>{children}{helper && <small>{helper}</small>}</label>;
}
