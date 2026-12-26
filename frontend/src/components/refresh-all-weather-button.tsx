"use client";

import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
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

export function RefreshAllWeatherButton() {
  const { locations } = useDashboard();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState("");

  async function refreshAll() {
    if (refreshing || locations.length === 0) return;

    setRefreshing(true);
    setStatus("Starting weather refresh for all cities.");
    let updated = 0;
    let alreadyFresh = 0;
    let attempted = 0;
    let stoppedByRateLimit = false;
    const failures: string[] = [];

    try {
      for (const [index, location] of locations.entries()) {
        setStatus(`Refreshing ${location.name} (${index + 1}/${locations.length}).`);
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
            failures.push(`${location.name}: API returned no refresh result.`);
          } else if (run.kinds.skipped === "fresh_snapshot") {
            alreadyFresh += 1;
          } else {
            const kindErrors: string[] = [];
            for (const [kind, result] of Object.entries(run.kinds)) {
              if (typeof result === "object" && result !== null) {
                kindErrors.push(`${kind}: ${result.error}`);
              }
            }
            if (kindErrors.length > 0) {
              failures.push(`${location.name}: ${kindErrors.join(", ")}`);
            } else {
              updated += 1;
            }
          }
        } catch (error) {
          failures.push(`${location.name}: ${error instanceof Error ? error.message : "Unexpected error."}`);
          if (error instanceof ApiError && error.status === 429) {
            stoppedByRateLimit = true;
          }
        }

        attempted += 1;
        if (stoppedByRateLimit) break;
      }

      await queryClient.invalidateQueries();
      router.refresh();

      const failureSummary = failures.length > 0
        ? ` ${failures.slice(0, 2).join("; ")}${failures.length > 2 ? `; and ${failures.length - 2} more failure(s).` : ""}`
        : "";
      if (stoppedByRateLimit) {
        setStatus(
          `Stopped after ${attempted} of ${locations.length} cities because the API rate-limited requests. ${updated} refreshed, ${alreadyFresh} already fresh.${failureSummary}`,
        );
      } else {
        setStatus(
          `Refresh complete: ${updated} updated, ${alreadyFresh} already fresh, ${failures.length} failed.${failureSummary}`,
        );
      }
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button type="button" variant="secondary" onClick={() => void refreshAll()} disabled={refreshing || locations.length === 0}>
        <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
        {refreshing ? "Refreshing…" : "Refresh all weather"}
      </Button>
      {status ? <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{status}</p> : null}
    </div>
  );
}
