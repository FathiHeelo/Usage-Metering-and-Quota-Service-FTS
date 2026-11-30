// Domain errors for the usage module. The routes map each class to an HTTP
// status; keep these separate from the user/plan module errors because the
// response bodies they map to are different (see usage.routes.ts).

export class UsageUserNotFoundError extends Error {
  constructor() {
    super("User was not found in this account");
    this.name = "UsageUserNotFoundError";
  }
}

export class IdempotencyConflictError extends Error {
  constructor() {
    super("The requestId was already used with different input");
    this.name = "IdempotencyConflictError";
  }
}
