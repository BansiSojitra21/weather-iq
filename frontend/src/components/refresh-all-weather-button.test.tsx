import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardProvider, useDashboard } from "@/components/dashboard-context";
import { RefreshAllWeatherButton } from "@/components/refresh-all-weather-button";

const refreshMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/components/dashboard-context", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/components/dashboard-context")>();
  return { ...original, useDashboard: vi.fn() };
});

const locations = [
  { id: 1, name: "Ahmedabad", country: "India", latitude: 23.0225, longitude: 72.5714, timezone: "Asia/Kolkata", elevation_m: 53, is_default: false },
  { id: 14, name: "Mumbai", country: "India", latitude: 19.076, longitude: 72.8777, timezone: "Asia/Kolkata", elevation_m: 6, is_default: true },
];

function renderButton() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DashboardProvider>
        <RefreshAllWeatherButton />
      </DashboardProvider>
    </QueryClientProvider>,
  );
}

function createDeferredResponse() {
  let resolveResponse: ((response: Response) => void) | undefined;
  const promise = new Promise<Response>((resolve) => {
    resolveResponse = resolve;
  });
  return {
    promise,
    resolve(response: Response) {
      if (!resolveResponse) throw new Error("Deferred response was not initialized.");
      resolveResponse(response);
    },
  };
}

beforeEach(() => {
  refreshMock.mockClear();
  vi.mocked(useDashboard).mockReturnValue({
    locations,
    locationId: 14,
    setLocationId: vi.fn(),
    location: locations[1],
    units: "metric",
    setUnits: vi.fn(),
    timeZone: "Asia/Kolkata",
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RefreshAllWeatherButton", () => {
  it("refreshes each location and reports updated and already-fresh results", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ runs: [{ location_id: 1, kinds: { current: 1, forecast: 24 } }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ runs: [{ location_id: 14, kinds: { skipped: "fresh_snapshot" } }] }), { status: 200 }),
      )
      .mockResolvedValue(new Response(JSON.stringify({ items: locations }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderButton();
    await user.click(screen.getByRole("button", { name: "Refresh all weather" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Refresh complete: 1 updated, 1 already fresh, 0 failed."));
    const report = screen.getByRole("region", { name: "Weather refresh report" });
    expect(report).toHaveTextContent(/Ahmedabad\s*Updated/);
    expect(report).toHaveTextContent(/Mumbai\s*Already fresh/);
    expect(report).toHaveTextContent("Snapshot is already fresh.");
    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(postCalls).toHaveLength(2);
    expect(postCalls[0]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ location_id: 1, kinds: ["current", "forecast"] }),
    });
    expect(postCalls[1]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ location_id: 14, kinds: ["current", "forecast"] }),
    });
    expect(refreshMock).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Close weather refresh report" }));
    expect(screen.queryByRole("region", { name: "Weather refresh report" })).not.toBeInTheDocument();
  });

  it("stops after a rate limit and reports that later cities were not attempted", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("Rate limited", { status: 429 }))
      .mockResolvedValue(new Response(JSON.stringify({ items: locations }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderButton();
    await user.click(screen.getByRole("button", { name: "Refresh all weather" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Stopped after 1 of 2 cities because the API rate-limited requests."));
    expect(screen.getByRole("region", { name: "Weather refresh report" })).toHaveTextContent(
      /Mumbai\s*Not attempted\s*Not attempted because the API rate-limited the refresh\./,
    );
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("shows server error details and continues refreshing other cities", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Weather provider timed out for this location." }), { status: 500 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ runs: [{ location_id: 14, kinds: { current: 1, forecast: 24 } }] }), { status: 200 }),
      )
      .mockResolvedValue(new Response(JSON.stringify({ items: locations }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderButton();
    await user.click(screen.getByRole("button", { name: "Refresh all weather" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Refresh complete: 1 updated, 0 already fresh, 1 failed."));
    const report = screen.getByRole("region", { name: "Weather refresh report" });
    expect(report).toHaveTextContent(/Ahmedabad\s*Failed/);
    expect(report).toHaveTextContent("Weather provider timed out for this location.");
    expect(report).toHaveTextContent(/Mumbai\s*Updated/);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
  });

  it("shows a colored, accessible progress value without a visible city counter", async () => {
    const firstResponse = createDeferredResponse();
    const secondResponse = createDeferredResponse();
    const fetchMock = vi.fn()
      .mockReturnValueOnce(firstResponse.promise)
      .mockReturnValueOnce(secondResponse.promise)
      .mockResolvedValue(new Response(JSON.stringify({ items: locations }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderButton();
    await user.click(screen.getByRole("button", { name: "Refresh all weather" }));

    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByRole("progressbar").querySelector("[data-progress-fill]")).toHaveStyle({ width: "0%" });
    expect(screen.getByRole("progressbar").querySelector(".weather-refresh-progress-active")).toBeInTheDocument();
    expect(screen.getByRole("button")).not.toHaveTextContent(/\(\d+\/\d+\)/);
    firstResponse.resolve(
      new Response(JSON.stringify({ runs: [{ location_id: 1, kinds: { current: 1, forecast: 24 } }] }), { status: 200 }),
    );
    await waitFor(() => expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50"));
    expect(screen.getByRole("progressbar").querySelector("[data-progress-fill]")).toHaveStyle({ width: "50%" });

    secondResponse.resolve(
      new Response(JSON.stringify({ runs: [{ location_id: 14, kinds: { current: 1, forecast: 24 } }] }), { status: 200 }),
    );
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Refresh complete: 2 updated, 0 already fresh, 0 failed."));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("progressbar").querySelector("[data-progress-fill]")).toHaveStyle({ width: "100%" });
  });

  it("dismisses the report with Escape and when clicking outside", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ runs: [{ location_id: 1, kinds: { current: 1, forecast: 24 } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ runs: [{ location_id: 14, kinds: { current: 1, forecast: 24 } }] }), { status: 200 }))
      .mockResolvedValue(new Response(JSON.stringify({ items: locations }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderButton();
    await user.click(screen.getByRole("button", { name: "Refresh all weather" }));
    await screen.findByRole("region", { name: "Weather refresh report" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Weather refresh report" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Refresh all weather" }));
    await screen.findByRole("region", { name: "Weather refresh report" });
    await user.click(document.body);
    expect(screen.queryByRole("region", { name: "Weather refresh report" })).not.toBeInTheDocument();
  });
});
