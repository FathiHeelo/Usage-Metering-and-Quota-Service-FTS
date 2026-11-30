import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  X,
} from "lucide-react";

export interface ToastState {
  tone: "success" | "error" | "info";
  message: string;
}

export function Toast({ toast, onClose }: { toast: ToastState; onClose: () => void }) {
  return <div className={`toast ${toast.tone}`} role="status">{toast.tone === "success" ? <CheckCircle2 /> : toast.tone === "error" ? <AlertTriangle /> : <BookOpen />}<span>{toast.message}</span><button onClick={onClose} aria-label="Dismiss message"><X /></button></div>;
}
