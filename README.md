# WeatherIQ

        WeatherIQ is a weather monitoring and analytics application. It combines observed and forecast weather data with forecasting, anomaly detection, risk indicators, and configurable threshold alerts.

## Features

- Ingests current, hourly, daily, and forecast data from Open-Meteo.
- Stores weather observations, forecasts, and alerts in SQLite or PostgreSQL.
- Provides a dashboard for weather conditions, analytics, forecasts, and regional risk.
- Supports threshold rules scoped to a selected city or all configured cities.
- Evaluates enabled rules and provides alert history and optional browser notifications.
- Includes model training, forecast evaluation, and anomaly detection workflows.

WeatherIQ analytics and alerts are informational and are not official weather warnings.

## Architecture

| Component | Path | Description |
|---|---|---|
| Web application | `frontend` | Next.js dashboard and API proxy |
| API | `services/api` | FastAPI endpoints and weather services |
| Machine learning | `ml` | Model training and anomaly detection |
| Scripts | `scripts` | Bootstrap, ingestion, and training workflows |
| Data | `data` | Local database and weather cache |
| Infrastructure | `infra` | Container and deployment configuration |

## Requirements

- Python 3.11 or later
- Node.js and npm
- Open-Meteo access for weather data ingestion

## Local development

Install backend and frontend dependencies from the repository root:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
Set-Location frontend
npm install
Set-Location ..
```

Configure the frontend proxy to reach the local API. The API key must match the backend key:

```powershell
$env:WEATHERIQ_API_KEY = "dev-weatheriq-key"
$env:API_INTERNAL_BASE_URL = "http://127.0.0.1:8000/api/v1"
```

Start the API and frontend:

```powershell
.\start.ps1
```

The dashboard is available at `http://localhost:3000`; the API is available at `http://127.0.0.1:8000`. The API creates the local SQLite database at `data/weatheriq.db` by default.

To load initial weather data, run:

```powershell
.\.venv\Scripts\python.exe scripts\bootstrap.py
```

## Configuration

Backend settings use the `WEATHERIQ_` environment variable prefix. Common settings include:

| Variable | Purpose |
|---|---|
| `WEATHERIQ_API_KEY` | API key required for write operations |
| `WEATHERIQ_DATABASE_URL` | Database connection URL; defaults to local SQLite |
| `WEATHERIQ_ALERT_SCHEDULE_ENABLED` | Enables periodic alert evaluation |
| `WEATHERIQ_ANOMALY_SCHEDULE_ENABLED` | Enables scheduled anomaly detection |

The Next.js server uses `API_INTERNAL_BASE_URL` for the FastAPI base URL, including `/api/v1`, and `WEATHERIQ_API_KEY` to authenticate write requests. For deployment, use a persistent database and configure matching API keys in the API and frontend environments. Do not use the local development key in production.

For Render, configure `API_INTERNAL_BASE_URL` on the frontend service with the API service's **Internal URL** from its Connect panel, followed by `/api/v1`. Keep both services in the same Render region so Next.js server-to-API requests use Render's private network instead of the API's public, rate-limited edge.

## Weather refresh behavior

The selected city is saved in each browser's local storage, so different browsers can show different cities on the same deployment. The dashboard checks its selected city's current weather every 30 minutes while open, and the API refreshes a snapshot when it is older than `WEATHERIQ_CACHE_TTL_MINUTES` (30 minutes by default).

The **Refresh all weather** control attempts to update current conditions and forecasts for every configured location, showing a colored progress fill as it works. Its report lists each city's result and any returned error details; locations with fresh snapshots are marked as already fresh, and cities skipped after an HTTP 429 are identified as not attempted. The current page is refreshed when processing finishes.

The GitHub Actions workflow at `.github/workflows/daily-weather-refresh.yml` requests a current-weather and forecast refresh for each configured location once daily at 06:00 India time. The workflow uses a non-cancelling concurrency group and the API skips locations whose database snapshot is already fresh. Per-location requests avoid timing out while refreshing the whole catalog in one API call. The API honors numeric and HTTP-date `Retry-After` headers and uses bounded exponential backoff with jitter; it stops a workflow after a rate limit rather than continuing to send requests for every city.

Open-Meteo documents that shared hosting IPs, including Render, may be rate-limited earlier and suggests Cloudflare Workers. The key-protected proxy in `cloudflare/open-meteo-worker.js` forwards only forecast requests and caches successful, identical requests for 30 minutes. The FastAPI backend also stores successful forecast responses in its database, deduplicates identical concurrent requests, serializes upstream requests (with a PostgreSQL advisory lock across API instances), and falls back to the last successful response on provider failure. Current weather and forecast endpoints continue serving the saved snapshot while a background refresh runs; response freshness includes stale and warning indicators.

1. Push the repository changes so Render deploys the updated API.
2. In Cloudflare, open **Workers & Pages** and select your existing WeatherIQ Worker. Keep its existing authentication secret, replace the Worker code with `cloudflare/open-meteo-worker.js`, and deploy it using the Free Workers plan. Do not create another Worker unless the existing one cannot be reused.
3. Confirm the Worker secret `WEATHERIQ_PROXY_KEY` is set. If it is missing, generate a strong value locally (for example, `python -c "import secrets; print(secrets.token_urlsafe(32))"`) and add it under **Settings → Variables and Secrets**; do not put the secret in GitHub or source code.
4. In the API service's environment, set `WEATHERIQ_FORECAST_URL` to `https://<your-worker>.<your-account>.workers.dev/v1/forecast` and `WEATHERIQ_FORECAST_PROXY_KEY` to the exact same secret value. Save and wait for the API to redeploy.
5. Use a persistent PostgreSQL database for deployed API instances. Set `WEATHERIQ_DATABASE_URL` to its connection URL. Neon is one option when you do not already have a persistent database; review Neon's current Free plan limits in its dashboard before choosing it. When automatic schema creation is disabled, run `alembic -c alembic.ini upgrade head` from `services/api`.
6. Run **Actions → Daily Weather Refresh → Run workflow** once. Check its log for `Processed <city>` entries without HTTP 429 errors.

The Worker endpoint rejects requests without the key. Cloudflare's Free Workers plan currently includes 100,000 Worker requests per day; limits and plan details can change. This routes forecast requests away from Render's shared outbound IP, but cannot guarantee availability if Open-Meteo rate-limits the Worker too.

To enable the daily GitHub Actions workflow:

1. Push the workflow to the repository's default branch.
2. In GitHub, open **Settings → Secrets and variables → Actions → Variables**, then create `WEATHER_API_BASE_URL` with the public API service URL ending in `/api/v1` (not the website URL).
3. In **Settings → Secrets and variables → Actions → Secrets**, create `WEATHERIQ_API_KEY` with the same API key configured on the backend.
4. Ensure the API is publicly reachable and uses persistent storage.
5. In **Actions → Daily Weather Refresh**, select **Run workflow** to test it. Future runs are automatic.

GitHub-hosted standard runners are free for public repositories. Private repositories use the included monthly Actions allowance and may incur charges if it is exceeded. Scheduled workflows run from the default branch and can be delayed or skipped during high GitHub Actions load; the once-daily schedule reduces repeated upstream traffic but cannot guarantee an exact run time. This scheduler wakes the deployed API only at its scheduled time; it does not require the website to be open or your computer to be on.

## Validation

Run backend tests from the repository root:

```powershell
python -m pytest
```

Run frontend checks from `frontend`:

```powershell
npm test
npm run lint
npm run build
```
