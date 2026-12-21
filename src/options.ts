import type { WrapGitError } from "./error.ts";

/** Taken as the last argument by every method. */
export interface CallOptions {
  /** Cancels the call, which then fails with `ABORTED`. A request other calls share goes on for them. */
  signal?: AbortSignal;
  /**
   * Called for each account or repository GitHub would not return while the rest of the answer is kept:
   * accounts that do not exist in `totals` for several, and repositories the token may not see.
   */
  onSkipped?: (error: WrapGitError, login: string) => void;
}
