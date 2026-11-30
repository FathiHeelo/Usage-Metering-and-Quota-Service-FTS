import { useState } from "react";
import type { Account, ActivePlan } from "../types";

export interface Session {
  apiKey: string;
  account: Account;
  accountPlan?: ActivePlan;
}

// The API key lives only in sessionStorage (cleared when the tab closes) and
// is sent solely in the X-API-Key header. This key name is persisted state:
// changing it would sign out anyone with an open session.
const SESSION_KEY = "quota-console-session";

function readSession(): Session | null {
  try {
    const value = sessionStorage.getItem(SESSION_KEY);
    return value ? (JSON.parse(value) as Session) : null;
  } catch {
    return null;
  }
}

/** Connected-account session, mirrored to sessionStorage on every change. */
export function useSession() {
  const [session, setSessionState] = useState<Session | null>(() => readSession());

  function setSession(next: Session | null) {
    setSessionState(next);
    if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(SESSION_KEY);
  }

  return { session, setSession };
}
