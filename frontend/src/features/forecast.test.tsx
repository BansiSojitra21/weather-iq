import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDashboard } from "@/components/dashboard-context";
import { ForecastPage } from "@/features/forecast";

vi.mock("@/components/dashboard-context", () => ({
  useDashboard: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ForecastPage", () => {
  it("refetches a cached prediction when the forecast page is opened", async () => {
    vi.mocked(useDashboard).mockReturnValue({
      locations: [],
      locationId: 14,
      setLocationId: vi.fn(),
      units: "metric",
      setUnits: vi.fn(),
      timeZone: "UTC",
    });
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const isPrediction = String(input).includes("predictions/temperature");
      const payload = isPrediction
        ? {
            model: { name: "temperature", version: "test", algorithm: "test" },
            predictions: [{
              horizon_days: 1,
              issued_at: "2026-12-25T00:00:00Z",
              target_time: "2026-12-26T00:00:00Z",
              predicted_temperature: 20,
              lower: 18,
              upper: 22,
              persistence_baseline: 19,
              statistical_baseline: null,
              interval: null,
              external_forecast: null,
            }],
            backtest: { label: "", by_horizon: null },
            external_benchmark: { available: false, note: "", by_lead_days: [] },
            limitations: null,
            comparison_note: "",
            unit_labels: { temperature: "°C", precipitation: "mm" },
          }
        : { daily: [] };
      return Promise.resolve(new Response(JSON.stringify(payload), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 5 * 60_000 } },
    });
    queryClient.setQueryData(["predict-temperature", 14, "metric"], {
      model: { name: "temperature", version: "old", algorithm: "test" },
      predictions: [{
        horizon_days: 1,
        issued_at: "2026-11-04T00:00:00Z",
        target_time: "2026-11-05T00:00:00Z",
        predicted_temperature: 20,
        lower: 18,
        upper: 22,
        persistence_baseline: 19,
        statistical_baseline: null,
        interval: null,
        external_forecast: null,
      }],
      backtest: { label: "", by_horizon: null },
      external_benchmark: { available: false, note: "", by_lead_days: [] },
      limitations: null,
      comparison_note: "",
      unit_labels: { temperature: "°C", precipitation: "mm" },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <ForecastPage />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/proxy/predictions/temperature",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });
});
