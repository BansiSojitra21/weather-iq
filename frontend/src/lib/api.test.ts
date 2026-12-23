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
});
