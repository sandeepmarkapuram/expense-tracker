import { ensureToken, expireToken } from './auth';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** fetch() with the bearer token; retries once with a fresh token after a 401. */
export async function googleFetch<T>(
  url: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  retried = false,
): Promise<T> {
  const token = await ensureToken();
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Network error. Check your internet connection.');
  }
  if (res.status === 401 && !retried) {
    expireToken(token);
    return googleFetch<T>(url, body, method, true);
  }
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new ApiError(res.status, detail?.error?.message ?? `Google request failed (${res.status}).`);
  }
  return (await res.json()) as T;
}
