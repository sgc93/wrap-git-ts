import { memoryCache, type CacheStore } from "./cache.ts";
import { WrapGitError } from "./error.ts";

export interface TransportOptions {
  token?: string;
  /** GraphQL endpoint. Change it for GitHub Enterprise. */
  endpoint?: string;
  fetch?: typeof fetch;
  /** Per-attempt timeout in milliseconds. */
  timeout?: number;
  /** Extra attempts after a transient failure. */
  retries?: number;
  /** `false` disables caching. Identical in-flight requests are always shared. */
  cache?: CacheStore | false;
  cacheTtl?: number;
  /** Requests allowed to run at once. */
  concurrency?: number;
  userAgent?: string;
}

export interface Usage {
  requests: number;
  retries: number;
  cacheHits: number;
  /** Rate-limit points spent by this client. */
  cost: number;
  remaining: number | null;
  resetAt: string | null;
}

export interface Transport {
  query<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
  readonly usage: Readonly<Usage>;
}

interface GraphQLBody {
  data?: Record<string, unknown> | null;
  errors?: { type?: string; message: string }[];
  message?: string;
}

const MAX_WAIT_SECONDS = 10;
// 499 is undocumented: GitHub sends it when it drops a slow query under load.
const TRANSIENT = new Set([499, 500, 502, 503, 504]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const limiter = (max: number) => {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
};

const retryAfterOf = (res: Response): number | undefined => {
  const after = Number(res.headers.get("retry-after"));
  if (after > 0) return after;
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  if (res.headers.get("x-ratelimit-remaining") === "0" && reset > 0)
    return Math.max(1, Math.ceil(reset - Date.now() / 1000));
  return undefined;
};

const httpError = (res: Response, message: string): WrapGitError => {
  const retryAfter = retryAfterOf(res);
  const options = { httpStatus: res.status, retryAfter };
  if (res.status === 401)
    return new WrapGitError("UNAUTHORIZED", "GitHub rejected the token. It may be invalid, expired or revoked.", options);
  if (res.status === 429 || (res.status === 403 && (retryAfter || /rate limit/i.test(message))))
    return new WrapGitError("RATE_LIMIT_EXCEEDED", "GitHub rate limit exceeded.", options);
  if (res.status === 403) return new WrapGitError("FORBIDDEN", message || "The token cannot access this resource.", options);
  if (res.status === 404) return new WrapGitError("NOT_FOUND", message || "Not found.", options);
  return new WrapGitError("GITHUB_API_ERROR", message || `GitHub responded with ${res.status}.`, options);
};

const graphqlError = ({ type, message }: { type?: string; message: string }): WrapGitError => {
  if (type === "NOT_FOUND") return new WrapGitError("NOT_FOUND", message);
  if (type === "RATE_LIMITED" || type === "RATE_LIMIT") return new WrapGitError("RATE_LIMIT_EXCEEDED", message);
  if (type === "FORBIDDEN" || type === "INSUFFICIENT_SCOPES") return new WrapGitError("FORBIDDEN", message);
  if (type === "RESOURCE_LIMITS_EXCEEDED" || /resource limits/i.test(message))
    return new WrapGitError("QUERY_TOO_LARGE", message);
  return new WrapGitError("BAD_REQUEST", message);
};

const isTransient = (error: WrapGitError): boolean =>
  error.code === "NETWORK_ERROR" ||
  error.code === "TIMEOUT" ||
  (error.code === "RATE_LIMIT_EXCEEDED" && (error.retryAfter ?? Infinity) <= MAX_WAIT_SECONDS) ||
  TRANSIENT.has(error.httpStatus ?? 0);

export const createTransport = (options: TransportOptions = {}): Transport => {
  const {
    token,
    endpoint = "https://api.github.com/graphql",
    timeout = 20_000,
    retries = 2,
    cacheTtl = 5 * 60_000,
    concurrency = 6,
    userAgent = "wrap-git"
  } = options;
  const cache = options.cache === false ? null : (options.cache ?? memoryCache());
  const request = options.fetch ?? fetch;
  const limited = limiter(concurrency);
  const inflight = new Map<string, Promise<unknown>>();
  const usage: Usage = { requests: 0, retries: 0, cacheHits: 0, cost: 0, remaining: null, resetAt: null };

  const attempt = async (body: string): Promise<Record<string, unknown>> => {
    usage.requests++;
    let res: Response;
    let json: GraphQLBody | null;
    try {
      res = await request(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": userAgent, Authorization: `bearer ${token}` },
        body,
        signal: AbortSignal.timeout(timeout)
      });
      json = (await res.json().catch((cause: unknown) => {
        if (cause instanceof SyntaxError) return null;
        throw cause;
      })) as GraphQLBody | null;
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === "TimeoutError";
      throw timedOut
        ? new WrapGitError("TIMEOUT", `GitHub did not answer within ${timeout} ms.`, { cause })
        : new WrapGitError("NETWORK_ERROR", "Could not reach GitHub.", { cause });
    }
    if (!res.ok) throw httpError(res, json?.message ?? "");
    // GitHub abandons slow queries with a 200 and an empty or cut-off body.
    if (!json) throw new WrapGitError("QUERY_TOO_LARGE", "GitHub gave up on the query before finishing it.", { httpStatus: 200 });
    if (json.errors?.[0]) throw graphqlError(json.errors[0]);
    if (!json.data) throw new WrapGitError("GITHUB_API_ERROR", "GitHub returned an empty response.", { httpStatus: res.status });

    const limit = json.data.rateLimit as { cost: number; remaining: number; resetAt: string } | undefined;
    if (limit) {
      usage.cost += limit.cost;
      usage.remaining = limit.remaining;
      usage.resetAt = limit.resetAt;
    }
    return json.data;
  };

  const send = async (body: string): Promise<Record<string, unknown>> => {
    for (let tries = 0; ; tries++) {
      try {
        return await attempt(body);
      } catch (error) {
        if (!(error instanceof WrapGitError) || tries >= retries || !isTransient(error)) throw error;
        usage.retries++;
        await sleep(error.retryAfter ? error.retryAfter * 1000 : 250 * 2 ** tries * (1 + Math.random()));
      }
    }
  };

  return {
    usage,
    async query<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
      if (!token)
        throw new WrapGitError("UNAUTHORIZED", "A GitHub token is required: the GraphQL API has no anonymous access.");
      const body = JSON.stringify({ query: query.replace(/\s+/g, " ").trim(), variables });

      const pending = inflight.get(body);
      if (pending) return pending as Promise<T>;

      const run = (async () => {
        const cached = await cache?.get(body);
        if (cached !== undefined && cached !== null) {
          usage.cacheHits++;
          return cached;
        }
        const data = await limited(() => send(body));
        await cache?.set(body, data, cacheTtl);
        return data;
      })().finally(() => inflight.delete(body));
      inflight.set(body, run);
      return run as Promise<T>;
    }
  };
};
