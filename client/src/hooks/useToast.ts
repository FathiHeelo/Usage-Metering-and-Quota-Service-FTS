import { useEffect, useState } from "react";
import type { ToastState } from "../components/common/Toast";

const TOAST_DURATION_MS = 4200;

/** One transient message at a time, dismissed automatically. */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return { toast, setToast };
}
