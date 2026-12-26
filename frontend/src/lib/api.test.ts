import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("preserves plain-text 429 responses as retryable API errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("Too Many Requests", {
          status: 429,
          headers: { "Retry-After": "5" },
        }),
      ),
    );

    await expect(api("weather/current")).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 5000,
    } satisfies Partial<ApiError>);
  });

  it("includes API-provided details for failed requests", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: "Weather provider timed out for this location." }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(api("ingestion/run")).rejects.toMatchObject({
      message: "Weather provider timed out for this location.",
      status: 500,
    } satisfies Partial<ApiError>);
  });

  it("preserves readable plain-text server errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("Database connection reset by peer", { status: 500 }),
      ),
    );

    await expect(api("ingestion/run")).rejects.toMatchObject({
      message: "Database connection reset by peer",
      status: 500,
    } satisfies Partial<ApiError>);
  });
});
