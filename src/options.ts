import type { WrapGitError } from "./error.ts";

/** Taken as the last argument by every method. */
export interface CallOptions {
  /**
   * Called for each account or repository GitHub would not return, when the rest of the answer is kept:
   * accounts that do not exist in `totals` for several, and repositories the token may not see.
   */
  onSkipped?: (error: WrapGitError, login: string) => void;
}
