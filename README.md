# Signal — Service health

A React and MUI operations dashboard for the bundled 30-day service usage extract. It includes URL-backed filters, headline KPIs, worsening-service signals, Recharts trends, a focusable service table, and an inline data-quality section.

## Run it

```bash
npm install
npm start        # builds and starts at http://localhost:3000
npm test         # data cleaning and aggregation tests
```
Requires Node 18+. `DATA_FILE` and `PORT` environment variables override the defaults. The original dataset is included at `data/service-usage.json` and is not modified.

## What the page shows
- Requests, error rate, p95 latency, and cost for the selected date range and optional service.
- Trend signals, daily traffic/error-rate/p95 charts, and a searchable service table. Filters are shareable through the URL.
- Data quality notes report each repair applied while loading the source data.

API: `GET /api/public-routes/usage?service=&q=&from=&to=`.

## Data problems I found and what I did
| Problem | Handling |
|---|---|
| Exact duplicate row (payments-api, 10-12) | Counted once |
| `Payments-API` row on 10-19 with web-gateway-sized volume | Normalized the name, kept the row closest to payments-api's normal volume, then reassigned the displaced row to the only missing service (web-gateway) because its request volume fits that service's median |
| Negative cost (search, 10-09, -130.28) | Treated as a sign flip and counted as 130.28 |
| Missing `p95_ms` values (media-resize 10-05, auth-api 10-15) | Kept null and excluded from latency averages |
| Rows out of order (ledger 10-25 appears after the 10-26 rows) | Sorted by date |
| Missing service-days | Detected and reported rather than filled in |
| Case/whitespace in service names | Normalized to lower case |

`search` errors and latency climb sharply late in the month; the dashboard surfaces this as a high-severity signal.

## Notes and limits
- p95 across days or services is a request-weighted average of daily p95s. That is an approximation, not a true p95.
- Tests use the bundled source extract and cover its known data defects.
- The production build and API/page smoke checks were run locally.

## One thing I'd change
Add a real identity-provider integration before deploying the private dashboard. The sign-out control is presentational only; no auth provider or credentials were supplied.

## Built with
Written with Codex/AI assistance; I reviewed the cleaning rules and thresholds myself.
