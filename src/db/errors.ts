const UNIQUE_VIOLATION = "23505";

/**
 * True when `error` is (or wraps) a PostgreSQL unique violation on the named
 * constraint. Drizzle wraps driver errors, so the original `pg` error with the
 * `code`/`constraint` fields can sit several `cause` levels down.
 *
 * Matching the constraint name keeps handling specific: an unrelated unique
 * violation must still surface as a real failure, not as a friendly 409.
 */
export function isUniqueViolation(
  error: unknown,
  constraintName: string,
): boolean {
  let current: unknown = error;

  while (typeof current === "object" && current !== null) {
    const databaseError = current as {
      cause?: unknown;
      code?: unknown;
      constraint?: unknown;
    };

    if (
      databaseError.code === UNIQUE_VIOLATION &&
      databaseError.constraint === constraintName
    ) {
      return true;
    }

    current = databaseError.cause;
  }

  return false;
}
