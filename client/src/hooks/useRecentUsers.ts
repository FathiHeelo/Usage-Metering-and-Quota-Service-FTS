import { useState } from "react";
import type { KnownUser } from "../types";

export const MAX_RECENT_USERS = 8;

// Recently used external user ids are remembered per account, in this browser
// session only. The key format is persisted state, so it must not change.
function storageKey(accountId: string): string {
  return `quota-console-users:${accountId}`;
}

function readKnownUsers(accountId: string): KnownUser[] {
  try {
    const value = sessionStorage.getItem(storageKey(accountId));
    return value ? (JSON.parse(value) as KnownUser[]).slice(0, MAX_RECENT_USERS) : [];
  } catch {
    return [];
  }
}

/**
 * Most-recently-used user ids for the connected account.
 * `accountId` is undefined while nobody is connected.
 */
export function useRecentUsers(accountId: string | undefined) {
  const [knownUsers, setKnownUsers] = useState<KnownUser[]>(() =>
    accountId ? readKnownUsers(accountId) : [],
  );

  /** Moves `user` to the front (deduplicated, capped) and persists the list. */
  function rememberUser(user: KnownUser) {
    if (!accountId) return;
    setKnownUsers((current) => {
      const next = [
        user,
        ...current.filter((item) => item.externalUserId !== user.externalUserId),
      ].slice(0, MAX_RECENT_USERS);
      sessionStorage.setItem(storageKey(accountId), JSON.stringify(next));
      return next;
    });
  }

  /** Switches to another account's remembered users (used when connecting). */
  function loadKnownUsers(nextAccountId: string) {
    setKnownUsers(readKnownUsers(nextAccountId));
  }

  function clearKnownUsers() {
    setKnownUsers([]);
  }

  return { knownUsers, rememberUser, loadKnownUsers, clearKnownUsers };
}
