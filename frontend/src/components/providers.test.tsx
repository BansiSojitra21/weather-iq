import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { shouldRetryQuery } from "@/components/providers";

describe("query retry policy", () => {
  it("does not retry a 429 without a useful Retry-After delay", () => {
    expect(shouldRetryQuery(0, new ApiError("Too Many Requests", 429))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError("Too Many Requests", 429, 0))).toBe(false);
  });

  it("allows only one delayed retry when a 429 includes Retry-After", () => {
    const error = new ApiError("Too Many Requests", 429, 5000);
    expect(shouldRetryQuery(0, error)).toBe(true);
    expect(shouldRetryQuery(1, error)).toBe(false);
  });

  it("keeps the single retry for other query failures", () => {
    expect(shouldRetryQuery(0, new Error("Temporary error"))).toBe(true);
    expect(shouldRetryQuery(1, new Error("Temporary error"))).toBe(false);
  });
});
