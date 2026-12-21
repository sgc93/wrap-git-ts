export type WrapGitErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMIT_EXCEEDED"
  | "QUERY_TOO_LARGE"
  | "BAD_REQUEST"
  | "GITHUB_API_ERROR"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  /** The call's `signal` was aborted. Its reason is the error's `cause`. */
  | "ABORTED"
  /** Public mode only: a page GitHub serves without a token no longer reads as expected. */
  | "PUBLIC_DATA_CHANGED";

export interface WrapGitErrorOptions {
  httpStatus?: number;
  retryAfter?: number;
  cause?: unknown;
}

export class WrapGitError extends Error {
  readonly code: WrapGitErrorCode;
  /** HTTP status returned by GitHub, when there was a response. */
  readonly httpStatus: number | undefined;
  /** Seconds to wait before trying again, when GitHub says so. */
  readonly retryAfter: number | undefined;

  constructor(code: WrapGitErrorCode, message: string, options: WrapGitErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "WrapGitError";
    this.code = code;
    this.httpStatus = options.httpStatus;
    this.retryAfter = options.retryAfter;
  }

  /** @deprecated Use `code`. */
  get status(): WrapGitErrorCode {
    return this.code;
  }
}
