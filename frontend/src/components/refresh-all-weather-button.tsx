"use client";

import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDashboard } from "@/components/dashboard-context";
import { Button } from "@/components/ui";
import { ApiError, api } from "@/lib/api";

type IngestionValue = number | string | { error: string };

type IngestionRun = {
  location_id: number;
  kinds: Record<string, IngestionValue>;
};

type IngestionResponse = {
  runs?: IngestionRun[];
};

type RefreshResult = {
  locationId: number;
  locationName: string;
  outcome: "updated" | "already-fresh" | "failed" | "not-attempted";
  detail?: string;
};

export function RefreshAllWeatherButton({ compact = false }: { compact?: boolean }) {
  const { locations } = useDashboard();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [report, setReport] = useState<RefreshResult[]>([]);
  const [reportOpen, setReportOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!reportOpen) return;

    function dismissReport(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setReportOpen(false);
      }
    }

    function dismissReportOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setReportOpen(false);
    }

    document.addEventListener("pointerdown", dismissReport);
    document.addEventListener("keydown", dismissReportOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissReport);
      document.removeEventListener("keydown", dismissReportOnEscape);
    };
  }, [reportOpen]);

  async function refreshAll() {
    if (refreshing || locations.length === 0) return;

    setRefreshing(true);
    setProgress(0);
    setReport([]);
    setReportOpen(false);
    setStatus("Starting weather refresh for all cities.");
    let attempted = 0;
    let stoppedByRateLimit = false;
    const results: RefreshResult[] = [];

    try {
      for (const location of locations) {
        setStatus(`Refreshing ${location.name}.`);
        let result: RefreshResult;
        try {
          const response = await api<IngestionResponse>("ingestion/run", {
            method: "POST",
            body: JSON.stringify({
              location_id: location.id,
              kinds: ["current", "forecast"],
            }),
          });
          const run = response.runs?.find((item) => item.location_id === location.id);
          if (!run) {
            result = {
              locationId: location.id,
              locationName: location.name,
              outcome: "failed",
              detail: "API returned no refresh result.",
            };
          } else {
            const kindErrors = Object.entries(run.kinds).flatMap(([kind, kindResult]) =>
              typeof kindResult === "object" && kindResult !== null
                ? [`${kind}: ${kindResult.error}`]
                : [],
            );
            if (kindErrors.length > 0) {
              result = {
                locationId: location.id,
                locationName: location.name,
                outcome: "failed",
                detail: kindErrors.join(", "),
              };
            } else if (run.kinds.skipped === "fresh_snapshot") {
              const historyCount = run.kinds.history_catch_up;
              result = {
                locationId: location.id,
                locationName: location.name,
                outcome: "already-fresh",
                detail: typeof historyCount === "number" && historyCount > 0
                  ? `Current snapshot is already fresh; added ${historyCount} daily history records.`
                  : "Snapshot is already fresh.",
              };
            } else {
              result = { locationId: location.id, locationName: location.name, outcome: "updated" };
            }
          }
        } catch (error) {
          result = {
            locationId: location.id,
            locationName: location.name,
            outcome: "failed",
            detail: error instanceof Error ? error.message : "Unexpected error.",
          };
          if (error instanceof ApiError && error.status === 429) {
            stoppedByRateLimit = true;
          }
        }

        results.push(result);
        setReport([...results]);
        attempted += 1;
        setProgress(Math.round((attempted / locations.length) * 100));
        if (stoppedByRateLimit) break;
      }

      if (stoppedByRateLimit) {
        results.push(
          ...locations.slice(attempted).map((location) => ({
            locationId: location.id,
            locationName: location.name,
            outcome: "not-attempted" as const,
            detail: "Not attempted because the API rate-limited the refresh.",
          })),
        );
        setReport([...results]);
      }

      await queryClient.invalidateQueries();
      router.refresh();

      const updated = results.filter((item) => item.outcome === "updated").length;
      const alreadyFresh = results.filter((item) => item.outcome === "already-fresh").length;
      const failures = results.filter((item) => item.outcome === "failed").length;
      const notAttempted = results.filter((item) => item.outcome === "not-attempted").length;
      if (stoppedByRateLimit) {
        setStatus(
          `Stopped after ${attempted} of ${locations.length} cities because the API rate-limited requests. ${updated} updated, ${alreadyFresh} already fresh, ${failures} failed, ${notAttempted} not attempted.`,
        );
      } else {
        setStatus(
          `Refresh complete: ${updated} updated, ${alreadyFresh} already fresh, ${failures} failed.`,
        );
      }
      setReportOpen(true);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <Button
        type="button"
        variant="secondary"
        size={compact ? "sm" : "default"}
        className="relative min-w-24 overflow-hidden"
        onClick={() => void refreshAll()}
        disabled={refreshing || locations.length === 0}
        aria-busy={refreshing}
        title={status || "Refresh current weather and forecasts for all cities"}
      >
        {refreshing || reportOpen ? (
          <span
            role="progressbar"
            aria-label="Refreshing weather for all cities"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-blue-100"
          >
            <span
              data-progress-fill
              aria-hidden
              className="absolute inset-y-0 left-0 bg-blue-600/50 transition-[width] duration-500"
              style={{ width: `${progress}%` }}
            />
            {refreshing ? (
              <span
                aria-hidden
                className="weather-refresh-progress-active absolute inset-y-0 left-0 w-1/4 bg-blue-600"
              />
            ) : null}
          </span>
        ) : null}
        <span className="relative inline-flex items-center gap-2">
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
          {refreshing ? "Refreshing…" : compact ? "Refresh" : "Refresh all weather"}
        </span>
      </Button>
      {reportOpen && report.length > 0 ? (
        <section
          role="region"
          aria-label="Weather refresh report"
          className="absolute right-0 top-full z-50 mt-2 max-h-80 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-border bg-white p-3 text-xs shadow-lg"
        >
          <div className="mb-2 flex items-start justify-between gap-2">
            <p role="status" aria-live="polite" className="font-medium text-foreground">{status}</p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close weather refresh report"
              onClick={() => setReportOpen(false)}
              className="h-7 w-7 shrink-0"
            >
              <X className="h-4 w-4" aria-hidden />
            </Button>
          </div>
          <ul className="divide-y divide-border">
            {report.map((item) => (
              <li key={item.locationId} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{item.locationName}</span>
                  <span
                    className={
                      item.outcome === "updated"
                        ? "text-ok"
                        : item.outcome === "already-fresh"
                          ? "text-muted-foreground"
                          : item.outcome === "failed"
                            ? "text-danger"
                            : "text-amber"
                    }
                  >
                    {item.outcome === "updated"
                      ? "Updated"
                      : item.outcome === "already-fresh"
                        ? "Already fresh"
                        : item.outcome === "failed"
                          ? "Failed"
                          : "Not attempted"}
                  </span>
                </div>
                {item.detail ? <p className="mt-1 break-words text-muted-foreground">{item.detail}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
