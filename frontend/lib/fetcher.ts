/**
 * Shared SWR fetcher + mutation fetcher.
 * All API calls go through `/api/...` (rewritten to the backend by next.config.mjs).
 */

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    credentials: "same-origin",
  });
  const body = await parseBody(res);
  if (!res.ok) {
    throw new ApiError(`Request failed: ${res.status}`, res.status, body);
  }
  return body as T;
}

type HttpMethod = "POST" | "PUT" | "PATCH" | "DELETE";

type MutationArg<TBody = unknown> = {
  arg?: TBody;
  method?: HttpMethod;
};

/**
 * Overloaded mutation fetcher.
 *   - feat/home callers: `mutationFetcher(url, { arg, method: "PATCH" })`
 *   - main callers:      `mutationFetcher(url, { arg }, "PUT")`
 * Both styles are supported; if `method` is given positionally it wins.
 */
export async function mutationFetcher<TResp, TBody = unknown>(
  url: string,
  opts?: MutationArg<TBody>,
  methodArg?: HttpMethod,
): Promise<TResp> {
  const { arg, method: optsMethod } = opts ?? {};
  const method: HttpMethod = methodArg ?? optsMethod ?? "POST";
  const res = await fetch(url, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    credentials: "same-origin",
    body: arg === undefined ? undefined : JSON.stringify(arg),
  });
  const body = await parseBody(res);
  if (!res.ok) {
    throw new ApiError(`Request failed: ${res.status}`, res.status, body);
  }
  return body as TResp;
}
