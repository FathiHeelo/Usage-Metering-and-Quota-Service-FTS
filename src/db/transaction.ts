import { eq } from "drizzle-orm";
import type { db } from "./index.js";
import { accounts } from "./schema.js";

/** The transaction-scoped client handed to `db.transaction(async (tx) => …)`. */
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Global lock order for every quota-affecting mutation:
 *
 *   account -> user -> account monthly usage -> user monthly usage
 *
 * Consuming usage, switching an account plan, switching a user plan and
 * editing a custom plan all start by locking the account row with this
 * function. Whichever transaction obtains the account lock first decides
 * whether the old or the new plan limits apply, and because everyone takes the
 * locks in the same order, transactions cannot deadlock each other.
 *
 * It must be called with the caller's `tx` so the lock is held until that
 * transaction commits or rolls back. Returns `undefined` when the account does
 * not exist; callers decide how to report that.
 */
export async function lockAccount(tx: DbTransaction, accountId: string) {
  const [account] = await tx
    .select({
      id: accounts.id,
      name: accounts.name,
      currentPlanId: accounts.currentPlanId,
    })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .for("update")
    .limit(1);

  return account;
}
