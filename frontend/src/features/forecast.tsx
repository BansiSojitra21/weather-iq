"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, CloudSun, Droplets, Gauge, ThermometerSun } from "lucide-react";
import { useDashboard } from "@/components/dashboard-context";
import { StatePanel } from "@/components/states";
import { Badge, Card } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { dateKeyInTimeZone, formatNumber } from "@/lib/format";

type TemperatureResponse = {
  model: { name: string; version: string; algorithm: string };
  predictions: {
    horizon_days: number;
    issued_at: string;
    target_time: string;
    predicted_temperature: number;
    lower: number | null;
    upper: number | null;
    persistence_baseline: number | null;
    statistical_baseline: number | null;
    interval: { test_coverage: number; note: string } | null;
    external_forecast: null | { temperature_min: number | null; temperature_max: number | null; note: string };
  }[];
  backtest: {
    label: string;
    by_horizon: {
      horizon_days: number;
      test: { mae: number; rmse: number; n: number };
      persistence_test: { mae: number };
      fourier_test: { mae: number };
      skill_vs_persistence: number | null;
    }[] | null;
  };
  external_benchmark: {
    available: boolean;
    note: string;
    by_lead_days: { lead_days: number; available: boolean; n?: number; temperature_mae_c?: number }[];
  };
  limitations: string | null;
  comparison_note: string;
  unit_labels: { temperature: string; precipitation: string };
};

const HORIZONS = [1, 2, 3, 7] as const;

type DailyWeatherResponse = {
  daily: {
    valid_at: string;
    precipitation_probability: number | null;
    precipitation: number | null;
  }[];
};

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof ThermometerSun;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="h-4 w-4 text-accent" aria-hidden />
        <span>{label}</span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </Card>
  );
}

export function ForecastPage() {
  const { locationId, units, timeZone } = useDashboard();
  const queryClient = useQueryClient();
  const [horizon, setHorizon] = useState<number>(1);
  const tempCacheKey = `weatheriq.cache.predict-temperature.${locationId}.${units}`;
  useEffect(() => {
    if (locationId == null) return;
    const queryKey = ["predict-temperature", locationId, units] as const;
    if (queryClient.getQueryData(queryKey) !== undefined) return;
    try {
      const stored = window.localStorage.getItem(tempCacheKey);
      if (stored) queryClient.setQueryData(queryKey, JSON.parse(stored) as TemperatureResponse);
    } catch {}
  }, [locationId, queryClient, tempCacheKey, units]);
  const temperature = useQuery({
    queryKey: ["predict-temperature", locationId, units],
    enabled: locationId != null,
    staleTime: 0,
    queryFn: async () => {
      const res = await api<TemperatureResponse>("predictions/temperature", {
        method: "POST",
        body: JSON.stringify({ location_id: locationId, horizons: [...HORIZONS], units }),
      });
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem(tempCacheKey, JSON.stringify(res));
        }
      } catch {}
      return res;
    },
  });
  const weather = useQuery({
    queryKey: ["current", locationId, units],
    enabled: locationId != null,
    queryFn: () => api<DailyWeatherResponse>(`weather/current?location_id=${locationId}&units=${units}`),
  });
  if (locationId == null || temperature.isLoading) return <StatePanel status="loading" />;
  if (temperature.isError) {
    return (
      <StatePanel
        status="error"
        message={temperature.error instanceof ApiError ? temperature.error.message : "Forecast unavailable."}
        onRetry={() => temperature.refetch()}
      />
    );
  }

  const data = temperature.data;
  const selected = data?.predictions.find((item) => item.horizon_days === horizon) ?? data?.predictions[0];
  const holdout = data?.backtest.by_horizon?.find((item) => item.horizon_days === selected?.horizon_days);
  const targetDay = dateKeyInTimeZone(selected?.target_time, timeZone);
  const targetDate = selected
    ? new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "short" }).format(new Date(selected.target_time))
    : "Unavailable";
  const sourceDate = selected
    ? new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "short" }).format(new Date(selected.issued_at))
    : "Unavailable";
  const issuedAtLabel = selected
    ? new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" }).format(new Date(selected.issued_at))
    : "Unavailable";
  const dailyOutlook = targetDay
    ? weather.data?.daily.find((item) => dateKeyInTimeZone(item.valid_at, timeZone) === targetDay)
    : undefined;
  const unit = data?.unit_labels.temperature ?? "°C";
  const change = selected?.persistence_baseline == null
    ? null
    : selected.predicted_temperature - selected.persistence_baseline;
  const ChangeIcon = change != null && change < 0 ? ArrowDown : ArrowUp;
  const direction = change == null ? "Yesterday comparison unavailable" : Math.abs(change) < 0.05
    ? "Close to the previous day's average"
    : `${formatNumber(Math.abs(change))} ${unit} ${change > 0 ? "warmer" : "cooler"} than the previous day's average`;
  const rainOutlook = (weather.data?.daily ?? []).slice(0, 7);
  const forecastRainfall = rainOutlook.flatMap((row) => row.precipitation == null ? [] : [row.precipitation]);
  const totalForecastRainfall = forecastRainfall.length
    ? forecastRainfall.reduce((sum, value) => sum + value, 0)
    : null;
  const highestRainChance = rainOutlook.reduce<number | null>(
    (highest, row) => row.precipitation_probability == null
      ? highest
      : Math.max(highest ?? 0, row.precipitation_probability),
    null,
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <Badge tone="accent">Forecast outlook</Badge>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl">See what the next days may bring</h1>
          <p className="mt-1 text-sm text-muted-foreground">Explore the model estimate, daily outlook, and the evidence behind each lead time.</p>
        </div>
        <div className="flex flex-col items-start gap-2 lg:items-end">
          <p className="px-1 text-xs text-muted-foreground lg:text-right">
            Target: <span className="font-medium text-foreground">{targetDate}</span>
          </p>
          <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-muted/60 p-1" role="group" aria-label="Forecast horizon">
            <span className="pl-3 pr-1 text-xs font-medium text-muted-foreground">Look ahead</span>
            {HORIZONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={horizon === days}
                onClick={() => setHorizon(days)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  horizon === days
                    ? "bg-accent text-white shadow-sm"
                    : "text-foreground/75 hover:bg-white hover:text-foreground"
                }`}
              >
                {days} day{days === 1 ? "" : "s"}
              </button>
            ))}
          </div>
        </div>
      </header>

      {selected ? (
        <>
          <Card className="overflow-hidden bg-white">
            <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">WeatherIQ model estimate</Badge>
                  <span className="text-xs text-muted-foreground">{horizon}-day outlook</span>
                </div>
                <p className="mt-6 text-sm text-muted-foreground">Expected daily mean temperature</p>
                <p className="mt-1 text-6xl font-semibold tracking-tight sm:text-7xl">
                  {formatNumber(selected.predicted_temperature)}<span className="ml-2 text-3xl text-muted-foreground">{unit}</span>
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                  <span className="inline-flex items-center gap-1.5 text-foreground">
                    <ChangeIcon className="h-4 w-4" aria-hidden />
                    {direction}
                  </span>
                  <span className="text-muted-foreground">Based on {sourceDate} daily data</span>
                </div>
                <p className="mt-5 max-w-xl text-xs leading-relaxed text-muted-foreground">{data?.limitations}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <div className="rounded-2xl border border-border bg-muted/50 p-4">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <ThermometerSun className="h-4 w-4" aria-hidden />
                    Model range
                  </div>
                  <p className="mt-2 text-2xl font-semibold">
                    {formatNumber(selected.lower)} <span className="text-muted-foreground">to</span> {formatNumber(selected.upper)} {unit}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {selected.interval
                      ? `Covered actual temperatures on ${(selected.interval.test_coverage * 100).toFixed(0)}% of past test days.`
                      : "Historical range check unavailable."}
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-muted/50 p-4">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CloudSun className="h-4 w-4" aria-hidden />
                    Daily range
                  </div>
                  {selected.external_forecast ? (
                    <>
                      <p className="mt-2 text-2xl font-semibold">
                        {formatNumber(selected.external_forecast.temperature_min)} <span className="text-muted-foreground">to</span> {formatNumber(selected.external_forecast.temperature_max)} {unit}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">Low to high</p>
                    </>
                  ) : <p className="mt-2 text-sm text-muted-foreground">No daily outlook is stored for this date.</p>}
                </div>
              </div>
            </div>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              icon={Droplets}
              label="Rain probability"
              value={dailyOutlook?.precipitation_probability == null ? "—" : `${dailyOutlook.precipitation_probability.toFixed(0)}%`}
              detail={dailyOutlook
                ? dailyOutlook.precipitation == null
                  ? "Daily outlook · amount unavailable"
                  : `Daily outlook · ${formatNumber(dailyOutlook.precipitation)} ${data?.unit_labels.precipitation} expected`
                : weather.isError
                  ? "Rain outlook unavailable"
                  : weather.isLoading
                    ? "Loading rain outlook"
                    : weather.data?.daily.length
                      ? "No rain estimate for this date"
                      : "Rain outlook is being refreshed or is unavailable"}
            />
            <MetricCard
              icon={Gauge}
              label="Past mean error"
              value={holdout ? `${holdout.test.mae.toFixed(2)} °C` : "—"}
              detail={holdout ? `MAE on ${holdout.test.n} held-out days · lower is better` : "No matching backtest"}
            />
            <MetricCard
              icon={ThermometerSun}
              label="Past error spread"
              value={holdout ? `${holdout.test.rmse.toFixed(2)} °C` : "—"}
              detail="RMSE on the chronological holdout"
            />
            <MetricCard
              icon={change != null && change < 0 ? ArrowDown : ArrowUp}
              label="Versus yesterday"
              value={change == null ? "—" : `${change > 0 ? "+" : ""}${formatNumber(change)} ${unit}`}
              detail="Difference from the persistence baseline"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">How reliable has this lead been?</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{data?.backtest.label} Errors are in °C; lower is better.</p>
                </div>
                <Badge tone={holdout?.skill_vs_persistence != null && holdout.skill_vs_persistence > 0 ? "ok" : "amber"}>
                  {holdout?.skill_vs_persistence == null
                    ? "Baseline comparison unavailable"
                    : holdout.skill_vs_persistence > 0
                      ? `${(holdout.skill_vs_persistence * 100).toFixed(2)}% less error than yesterday`
                      : holdout.skill_vs_persistence < 0
                        ? `${(Math.abs(holdout.skill_vs_persistence) * 100).toFixed(2)}% more error than yesterday`
                        : "Same error as yesterday"}
                </Badge>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(data?.backtest.by_horizon ?? []).map((row) => (
                  <button
                    key={row.horizon_days}
                    type="button"
                    onClick={() => setHorizon(row.horizon_days)}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      row.horizon_days === selected.horizon_days
                        ? "border-accent bg-accent/5"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <span className="block text-xs text-muted-foreground">{row.horizon_days} day{row.horizon_days === 1 ? "" : "s"}</span>
                    <span className="mt-1 block text-lg font-semibold">{row.test.mae.toFixed(2)}°</span>
                    <span className="text-xs text-muted-foreground">MAE · {row.test.n} days</span>
                  </button>
                ))}
              </div>
              <p className="mt-4 text-xs text-muted-foreground">A positive skill means lower average error than repeating yesterday; a negative skill means higher error. Past performance does not guarantee future results.</p>
              {holdout ? (() => {
                const comparisons = [
                  { label: "WeatherIQ model", mae: holdout.test.mae },
                  { label: "Repeat yesterday", mae: holdout.persistence_test.mae },
                  { label: "Seasonal pattern", mae: holdout.fourier_test.mae },
                ];
                const maxError = Math.max(...comparisons.map((item) => item.mae), 0.01);
                return (
                  <div className="mt-4 rounded-xl bg-muted/60 p-3">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-medium">Error against simple benchmarks</h3>
                      <span className="text-xs text-muted-foreground">MAE in °C · lower is better</span>
                    </div>
                    <div className="grid gap-3">
                      {comparisons.map((item) => (
                        <div key={item.label} className="grid grid-cols-[7rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-xs">
                          <span className="text-muted-foreground">{item.label}</span>
                          <div className="h-2 rounded-full bg-foreground/10">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${Math.max(2, (item.mae / maxError) * 100)}%` }}
                            />
                          </div>
                          <span className="text-right font-medium">{item.mae.toFixed(2)}°</span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Compared on the same {holdout.test.n} held-out days for the {selected.horizon_days}-day lead.
                    </p>
                  </div>
                );
              })() : null}
            </Card>

            <Card className="min-w-0 overflow-hidden p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Rain outlook · next 7 days</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Forecast issued {issuedAtLabel}</p>
                </div>
                <Badge tone="accent">Forecast</Badge>
              </div>
              {weather.isLoading ? (
                <p className="mt-5 text-sm text-muted-foreground">Loading the daily rain forecast…</p>
              ) : weather.isError ? (
                <div className="mt-5 rounded-xl border border-danger/20 bg-danger/5 p-3">
                  <p className="text-sm text-danger">
                    {weather.error instanceof ApiError
                      ? weather.error.message
                      : "The rain forecast could not be loaded."}
                  </p>
                  <button type="button" className="mt-2 text-xs font-medium text-accent underline" onClick={() => weather.refetch()}>
                    Try again
                  </button>
                </div>
              ) : rainOutlook.length ? (
                <>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-muted/60 p-3">
                      <p className="text-xs text-muted-foreground">Highest rain chance</p>
                      <p className="mt-1 text-lg font-semibold">
                        {highestRainChance == null ? "—" : `${formatNumber(highestRainChance, 0)}%`}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Across the forecast period</p>
                    </div>
                    <div className="rounded-xl bg-muted/60 p-3">
                      <p className="text-xs text-muted-foreground">Expected rainfall</p>
                      <p className="mt-1 text-lg font-semibold">
                        {formatNumber(totalForecastRainfall)} <span className="text-xs font-normal text-muted-foreground">{data?.unit_labels.precipitation}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Total for available days</p>
                    </div>
                  </div>
                  <ul className="mt-3 divide-y divide-border">
                    {rainOutlook.map((day) => {
                      const chance = day.precipitation_probability;
                      const date = new Date(day.valid_at);
                      const label = Number.isNaN(date.getTime())
                        ? "Date unavailable"
                        : new Intl.DateTimeFormat("en-GB", {
                            timeZone,
                            weekday: "short",
                            day: "2-digit",
                            month: "short",
                          }).format(date);
                      return (
                        <li key={day.valid_at} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm">
                          <span className="text-xs font-medium text-muted-foreground">{label}</span>
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="w-9 shrink-0 text-xs tabular-nums">{chance == null ? "—" : `${formatNumber(chance, 0)}%`}</span>
                            <div
                              className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
                              role="meter"
                              aria-label={`${label} rain probability`}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={chance ?? 0}
                            >
                              <div
                                className="h-full rounded-full bg-accent transition-[width]"
                                style={{ width: `${Math.min(100, Math.max(0, chance ?? 0))}%` }}
                              />
                            </div>
                          </div>
                          <span className="text-right text-xs tabular-nums text-muted-foreground">
                            {formatNumber(day.precipitation)} {data?.unit_labels.precipitation}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">Rain probability and expected amount · daily forecast, not observed rainfall.</p>
                </>
              ) : (
                <p className="mt-5 rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">
                  Daily rain forecast is not available yet. It may appear after the weather data refresh completes.
                </p>
              )}
            </Card>
          </div>

        </>
      ) : <StatePanel status="empty" message="The model did not return a prediction for this lead time." />}
    </div>
  );
}
