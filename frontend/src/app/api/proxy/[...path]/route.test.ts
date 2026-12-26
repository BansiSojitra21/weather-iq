import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("API proxy", () => {
  it("turns an HTML 429 challenge into an actionable no-store response", async () => {
    vi.stubEnv("API_INTERNAL_BASE_URL", "https://api.example.test/api/v1");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<!doctype html><html><title>Just a moment...</title></html>", {
          status: 429,
          headers: { "Content-Type": "text/html", "Retry-After": "30" },
        }),
      ),
    );
    const request = new NextRequest("https://weather.example.test/api/proxy/analytics/trends");

    const response = await GET(request, {
      params: Promise.resolve({ path: ["analytics", "trends"] }),
    });

    expect(response.status).toBe(429);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("retry-after")).toBe("30");
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "upstream_rate_limited", message: expect.stringContaining("API_INTERNAL_BASE_URL") },
    });
  });

  it("does not cache non-success API responses", async () => {
    vi.stubEnv("API_INTERNAL_BASE_URL", "https://api.example.test/api/v1");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Unavailable", { status: 503 })));
    const request = new NextRequest("https://weather.example.test/api/proxy/analytics/trends");

    const response = await GET(request, {
      params: Promise.resolve({ path: ["analytics", "trends"] }),
    });

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("cdn-cache-control")).toBe("no-store");
  });
});
