export class ApiError extends Error {
  status: number;
  retryAfterMs: number | null;

  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const retryAt = Date.parse(value);
  return Number.isNaN(retryAt) ? null : Math.max(0, retryAt - Date.now());
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const isGet = !init?.method || init.method.toUpperCase() === "GET";
  const response = await fetch(`/api/proxy/${path.replace(/^\//, "")}`, {
    ...init,
    headers,
    cache: isGet ? "default" : "no-store",
  });
  const text = await response.text();
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    if (text) {
      try {
        const payload = JSON.parse(text) as {
          error?: { message?: string } | string;
          detail?: { message?: string } | string;
          message?: string;
        };
        const errorMessage = typeof payload.error === "string" ? payload.error : payload.error?.message;
        const detailMessage = typeof payload.detail === "string"
          ? payload.detail
          : payload.detail && typeof payload.detail === "object"
            ? payload.detail.message
            : undefined;
        message = errorMessage || detailMessage || payload.message || message;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        const plainText = text.trim();
        if (plainText && !plainText.startsWith("<")) {
          message = plainText.slice(0, 300);
        }
      }
    }
    throw new ApiError(message, response.status, parseRetryAfter(response.headers.get("Retry-After")));
  }
  return (text ? JSON.parse(text) : null) as T;
}
