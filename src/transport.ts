import { memoryCache, type CacheStore } from "./cache.ts";
import { WrapGitError, type WrapGitErrorCode } from "./error.ts";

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
  /** Points allowed per hour: 5,000 with a token, 60 per address without one. */
  limit: number | null;
  remaining: number | null;
  resetAt: string | null;
}

export interface GetOptions {
  accept: string;
  /** Said in place of the usual message when GitHub limits the request. */
  limited?: string;
}

export interface QueryOptions {
  /** Accept a missing account as `null` when others were asked for in the same query. */
  several?: boolean;
}

/** A list item GitHub would not return. */
export interface Withheld {
  code: WrapGitErrorCode;
  message: string;
}

export interface Transport {
  /** Repositories GitHub withholds from a list are `null` in the answer, and described in its `withheld`. */
  query<T>(query: string, variables?: Record<string, unknown>, options?: QueryOptions): Promise<T & { withheld?: Withheld[] }>;
  /** A GET with no token, through the same cache, retries and limits. What `read` returns is what is cached. */
  get<T>(url: string, options: GetOptions, read: (body: string) => T): Promise<T>;
  readonly usage: Readonly<Usage>;
}

interface GraphQLError {
  type?: string;
  path?: (string | number)[];
  message: string;
}

interface GraphQLBody {
  data?: Record<string, unknown> | null;
  errors?: GraphQLError[];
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

const messageOf = (body: string): string => {
  try {
    return (JSON.parse(body) as { message?: string }).message ?? "";
  } catch {
    return "";
  }
};

const retryAfterOf = (res: Response): number | undefined => {
  const after = Number(res.headers.get("retry-after"));
  if (after > 0) return after;
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  if (res.headers.get("x-ratelimit-remaining") === "0" && reset > 0)
    return Math.max(1, Math.ceil(reset - Date.now() / 1000));
  return undefined;
};

const httpError = (res: Response, message: string, limited = "GitHub rate limit exceeded."): WrapGitError => {
  const retryAfter = retryAfterOf(res);
  const options = { httpStatus: res.status, retryAfter };
  if (res.status === 401)
    return new WrapGitError("UNAUTHORIZED", "GitHub rejected the token. It may be invalid, expired or revoked.", options);
  if (res.status === 429 || (res.status === 403 && (retryAfter || /rate limit/i.test(message))))
    return new WrapGitError("RATE_LIMIT_EXCEEDED", limited, options);
  if (res.status === 403) return new WrapGitError("FORBIDDEN", message || "GitHub refused access to this resource.", options);
  if (res.status === 404) return new WrapGitError("NOT_FOUND", message || "Not found.", options);
  return new WrapGitError("GITHUB_API_ERROR", message || `GitHub responded with ${res.status}.`, options);
};

const graphqlError = ({ type, message }: GraphQLError): WrapGitError => {
  if (type === "NOT_FOUND") return new WrapGitError("NOT_FOUND", message);
  if (type === "RATE_LIMITED" || type === "RATE_LIMIT") return new WrapGitError("RATE_LIMIT_EXCEEDED", message);
  if (type === "FORBIDDEN" || type === "INSUFFICIENT_SCOPES") return new WrapGitError("FORBIDDEN", message);
  if (type === "RESOURCE_LIMITS_EXCEEDED" || /resource limits/i.test(message))
    return new WrapGitError("QUERY_TOO_LARGE", message);
  return new WrapGitError("BAD_REQUEST", message);
};

/** Where an error left its hole: the path down to the first `null`. */
const holeOf = (data: unknown, path: (string | number)[] = []): (string | number)[] | null => {
  let value = data;
  for (const [i, key] of path.entries()) {
    value = (value as Record<string | number, unknown> | undefined)?.[key];
    if (value === null) return path.slice(0, i + 1);
  }
  return null;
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
  const usage: Usage = { requests: 0, retries: 0, cacheHits: 0, cost: 0, limit: null, remaining: null, resetAt: null };

  const reach = async <T>(url: string, init: RequestInit, read: (res: Response) => Promise<T>): Promise<{ res: Response; body: T }> => {
    usage.requests++;
    try {
      const res = await request(url, { ...init, signal: AbortSignal.timeout(timeout) });
      return { res, body: await read(res) };
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === "TimeoutError";
      throw timedOut
        ? new WrapGitError("TIMEOUT", `GitHub did not answer within ${timeout} ms.`, { cause })
        : new WrapGitError("NETWORK_ERROR", "Could not reach GitHub.", { cause });
    }
  };

  const graphql = async (body: string, { several }: QueryOptions): Promise<Record<string, unknown>> => {
    const { res, body: json } = await reach(
      endpoint,
      { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": userAgent, Authorization: `bearer ${token}` }, body },
      (res) =>
        res.json().catch((cause: unknown) => {
          if (cause instanceof SyntaxError) return null;
          throw cause;
        }) as Promise<GraphQLBody | null>
    );
    if (!res.ok) throw httpError(res, json?.message ?? "");
    // GitHub abandons slow queries with a 200 and an empty or cut-off body.
    if (!json) throw new WrapGitError("QUERY_TOO_LARGE", "GitHub gave up on the query before finishing it.", { httpStatus: 200 });

    const limit = json.data?.rateLimit as { cost: number; limit: number; remaining: number; resetAt: string } | undefined;
    if (limit) {
      usage.cost += limit.cost;
      usage.limit = limit.limit;
      usage.remaining = limit.remaining;
      usage.resetAt = limit.resetAt;
    }

    const withheld: Withheld[] = [];
    for (const each of json.errors ?? []) {
      const error = graphqlError(each);
      const hole = holeOf(json.data, each.path);
      const missing = several && hole?.length === 1 && error.code === "NOT_FOUND";
      const item = hole?.at(-2) === "nodes" && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");
      if (!missing && !item) throw error;
      if (item) withheld.push({ code: error.code, message: error.message });
    }
    if (!json.data) throw new WrapGitError("GITHUB_API_ERROR", "GitHub returned an empty response.", { httpStatus: res.status });
    return withheld.length ? { ...json.data, withheld } : json.data;
  };

  const plain = async <T>(url: string, { accept, limited }: GetOptions, read: (body: string) => T): Promise<T> => {
    const { res, body } = await reach(url, { headers: { Accept: accept, "User-Agent": userAgent } }, (res) => res.text());
    // Only the REST API counts against the hourly limit; github.com pages send no such headers.
    const remaining = res.headers.get("x-ratelimit-remaining");
    if (remaining !== null) {
      usage.cost++;
      usage.limit = Number(res.headers.get("x-ratelimit-limit")) || usage.limit;
      usage.remaining = Number(remaining);
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      if (reset > 0) usage.resetAt = new Date(reset * 1000).toISOString();
    }
    if (!res.ok) throw httpError(res, messageOf(body), limited);
    return read(body);
  };

  const send = async <T>(attempt: () => Promise<T>): Promise<T> => {
    for (let tries = 0; ; tries++) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof WrapGitError) || tries >= retries || !isTransient(error)) throw error;
        usage.retries++;
        await sleep(error.retryAfter ? error.retryAfter * 1000 : 250 * 2 ** tries * (1 + Math.random()));
      }
    }
  };

  const shared = <T>(key: string, attempt: () => Promise<T>): Promise<T> => {
    const pending = inflight.get(key);
    if (pending) return pending as Promise<T>;

    const run = (async () => {
      const cached = await cache?.get(key);
      if (cached !== undefined && cached !== null) {
        usage.cacheHits++;
        return cached as T;
      }
      const data = await limited(() => send(attempt));
      await cache?.set(key, data, cacheTtl);
      return data;
    })().finally(() => inflight.delete(key));
    inflight.set(key, run);
    return run;
  };

  return {
    usage,
    query<T>(query: string, variables: Record<string, unknown> = {}, options: QueryOptions = {}): Promise<T & { withheld?: Withheld[] }> {
      if (!token)
        return Promise.reject(
          new WrapGitError(
            "UNAUTHORIZED",
            "A GitHub token is required: the GraphQL API has no anonymous access. createPublicWrapGit() reads public data without one."
          )
        );
      const body = JSON.stringify({ query: query.replace(/\s+/g, " ").trim(), variables });
      return shared(body, () => graphql(body, options)) as Promise<T & { withheld?: Withheld[] }>;
    },
    get: (url, options, read) => shared(`GET ${url}`, () => plain(url, options, read))
  };
};
