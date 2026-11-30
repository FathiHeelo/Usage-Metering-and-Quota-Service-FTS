import assert from "node:assert/strict";
import { pool } from "../../src/db/index.js";

// Deterministic concurrency control for integration tests.
//
// Technique: hold a real row lock on the account from a SEPARATE connection,
// start HTTP requests that must queue behind it, wait until PostgreSQL reports
// them as blocked, and only then release the lock. Ordering is therefore
// driven by observed database state, never by sleeps or guessed timing.

export interface AccountLock {
  /** Commits and releases the held lock, letting queued operations proceed. */
  release(): Promise<void>;
  /** Rolls back and releases; safe to call from `finally` after release(). */
  cleanup(): Promise<void>;
}

/**
 * Locks the account row (`FOR UPDATE`) on its own connection, which is exactly
 * the first lock every quota-affecting service transaction takes.
 */
export async function holdAccountLock(accountId: string): Promise<AccountLock> {
  const client = await pool.connect();
  let open = true;

  await client.query("BEGIN");
  await client.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [
    accountId,
  ]);

  return {
    async release(): Promise<void> {
      if (!open) return;
      await client.query("COMMIT");
      open = false;
      client.release();
    },
    async cleanup(): Promise<void> {
      if (!open) return;
      await client.query("ROLLBACK");
      open = false;
      client.release();
    },
  };
}

/**
 * Counts active backends currently waiting on a lock. The count is
 * database-wide, so callers take a baseline first and wait for
 * `baseline + n`; the test files that use it must not run in parallel against
 * the same database (CI runs them sequentially).
 */
export async function countLockWaiters(): Promise<number> {
  const result = await pool.query<{ count: number }>(`
    SELECT count(*)::int AS count
    FROM pg_stat_activity
    WHERE datname = current_database()
      AND pid <> pg_backend_pid()
      AND state = 'active'
      AND wait_event_type = 'Lock'
  `);
  return result.rows[0]?.count ?? 0;
}

/**
 * Polls until at least `minimum` operations are blocked on a lock.
 *
 * The deadline uses `performance.now()` on purpose: the UTC month-rollover
 * test replaces the global `Date` with `mock.timers`, which freezes
 * `Date.now()`. A `Date.now()` deadline would then never expire.
 */
export async function waitForLockWaiters(minimum: number): Promise<void> {
  const deadline = performance.now() + 5_000;

  while (performance.now() < deadline) {
    if ((await countLockWaiters()) >= minimum) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  assert.fail(`Timed out waiting for ${minimum} blocked database operations`);
}
