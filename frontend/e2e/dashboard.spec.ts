import { expect, test } from "@playwright/test";

const cachedCurrentWeather = {
  observation: {
    temperature: 25,
    apparent_temperature: 25,
    humidity: 50,
    precipitation: 0,
    wind_speed: 10,
    wind_direction: "N",
    pressure: 1013,
    cloud_cover: 20,
    condition: "Clear",
    observed_at: "2026-12-22T00:00:00Z",
    retrieved_at: "2026-12-22T00:00:00Z",
    kind: "observation",
  },
  today_forecast: {
    kind: "forecast",
    temperature_min: 20,
    temperature_max: 30,
    sunrise: null,
    sunset: null,
    retrieved_at: "2026-12-22T00:00:00Z",
  },
  hourly: [],
  daily: [],
  freshness: { retrieved_at: "2026-12-22T00:00:00Z", stale: false },
  unit_labels: { temperature: "°C", precipitation: "mm", wind: "km/h", pressure: "hPa" },
};

const cachedTemperatureForecast = {
  model: { name: "test", version: "1", algorithm: "test" },
  predictions: [{
    horizon_days: 1,
    issued_at: "2026-12-22T00:00:00Z",
    target_time: "2026-12-23T00:00:00Z",
    predicted_temperature: 25,
    lower: 23,
    upper: 27,
    persistence_baseline: 24,
    statistical_baseline: 24,
    interval: null,
    external_forecast: null,
  }],
  backtest: { label: "Test backtest", by_horizon: [] },
  external_benchmark: { available: false, note: "", by_lead_days: [] },
  limitations: null,
  comparison_note: "",
  unit_labels: { temperature: "°C", precipitation: "mm" },
};

function trackHydrationErrors(page: import("@playwright/test").Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /hydration|react error #418/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  return errors;
}

test("overview page loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("not a replacement for official emergency alerts")).toBeVisible();
});

test("cached weather data does not cause a hydration error", async ({ page }) => {
  const hydrationErrors = trackHydrationErrors(page);
  await page.addInitScript((data) => {
    localStorage.setItem("weatheriq.cache.current.14.metric", JSON.stringify(data));
  }, cachedCurrentWeather);
  await page.route("**/api/proxy/weather/current**", (route) =>
    route.fulfill({ json: cachedCurrentWeather }),
  );

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(hydrationErrors).toEqual([]);
});

test("cached temperature predictions do not cause a hydration error", async ({ page }) => {
  const hydrationErrors = trackHydrationErrors(page);
  await page.addInitScript((data) => {
    localStorage.setItem("weatheriq.cache.predict-temperature.14.metric", JSON.stringify(data));
  }, cachedTemperatureForecast);
  await page.route("**/api/proxy/predictions/temperature**", (route) =>
    route.fulfill({ json: cachedTemperatureForecast }),
  );
  await page.route("**/api/proxy/weather/current**", (route) =>
    route.fulfill({ json: { daily: [] } }),
  );

  await page.goto("/forecast");
  await expect(page.getByRole("heading", { name: "See what the next days may bring" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "See what the next days may bring" })).toBeVisible();
  expect(hydrationErrors).toEqual([]);
});

test("analytics date defaults remain hydration-safe across date boundaries", async ({ page }) => {
  const hydrationErrors = trackHydrationErrors(page);
  await page.clock.setFixedTime(new Date("2000-01-01T00:01:00Z"));
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Historical analytics" })).toBeVisible();
  await expect(page.getByLabel("Start")).not.toHaveValue("");
  await expect(page.getByLabel("End")).not.toHaveValue("");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Historical analytics" })).toBeVisible();
  expect(hydrationErrors).toEqual([]);
});

test("historical filters change the selected variable", async ({ page }) => {
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Historical analytics" })).toBeVisible();
  await page.getByLabel("Weather variable").selectOption("precipitation");
  await expect(page.getByRole("heading", { name: "precipitation and 7-day rolling mean" })).toBeVisible();
});

test("forecast page shows a model prediction or an honest unavailable state", async ({ page }) => {
  await page.goto("/forecast");
  await expect(page.getByRole("heading", { name: "See what the next days may bring" })).toBeVisible();
  await expect(
    page.getByText("WeatherIQ model estimate").or(page.getByText(/Forecast unavailable|No trained temperature model/i)),
  ).toBeVisible();
});

test("weather intelligence shows transparent risk and alert controls", async ({ page }) => {
  await page.goto("/weather-intelligence");
  await expect(page.getByRole("heading", { name: "Weather Intelligence & Alerts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transparent weather risk index" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Threshold rules" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Alert history" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Evaluate selected city" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "India city risk map" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open notifications and recent alerts" })).toBeVisible();
  await page.getByRole("button", { name: "Open notifications and recent alerts" }).click();
  await expect(page.getByRole("region", { name: "Notifications and recent alerts" })).toBeVisible();
  await expect(page.getByText("Recent alert history")).toBeVisible();
  await expect(page.getByRole("link", { name: "View full alert history" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Turn (on|off) Chrome notifications/ })).toBeVisible();
  const cityDropdown = page.getByRole("button", { name: "Location" });
  const unitsDropdown = page.getByRole("button", { name: "Units" });
  await expect(cityDropdown).toBeVisible();
  await expect(unitsDropdown).toBeVisible();
  expect(await cityDropdown.getAttribute("class")).toBe(await unitsDropdown.getAttribute("class"));

  await cityDropdown.click();
  const cityOptions = page.getByRole("listbox", { name: "Location" });
  await expect(cityOptions).toBeVisible();
  expect(await cityOptions.evaluate((element) => element.scrollHeight)).toBeGreaterThan(
    await cityOptions.evaluate((element) => element.clientHeight),
  );
  await cityOptions.getByRole("option").first().click();

  await unitsDropdown.click();
  await page.getByRole("listbox", { name: "Units" }).getByRole("option", { name: "Imperial" }).click();
  await expect(unitsDropdown).toContainText("Imperial");
});
