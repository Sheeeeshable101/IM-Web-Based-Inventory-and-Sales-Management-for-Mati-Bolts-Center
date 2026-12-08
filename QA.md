# Mati Bolts Center QA Report

## Summary

The application passed the automated checks listed below. The documented manual checks were performed against the local application and the connected Supabase project; this is not a Vercel deployment sign-off or a formal load test.

| Area | Result |
|---|---|
| Backend automated tests | PASS — 11 tests |
| Shared-schema tests | PASS — 3 tests |
| Backend syntax checks | PASS |
| Frontend production build | PASS |
| Local role-based workflows | PASS for the flows described below |
| Hosted deployment, recovery, and uptime | NOT VERIFIED |

## Environment and evidence

- Frontend and API were exercised locally at `http://127.0.0.1:3000`.
- The app uses an Express API and Supabase PostgreSQL. The connected Supabase branch was labeled `main · PRODUCTION`; the project owner identified it as the assessment/testing project and authorized the QA writes described here.
- Screenshot evidence was previously saved but has been removed from the repository. The results below are based on the local application checks and automated test outputs.

## Manual workflow checks

| Feature | Check performed | Result |
|---|---|---|
| Health and local app | Opened the local app and checked `/api/health`. | PASS — HTTP 200 |
| Admin workspace | Loaded dashboard, inventory/catalog, orders, stock-in, attendance, categories, suppliers, customers, user management, reports, and activity log pages. | PASS — pages loaded |
| Staff and customer workflows | Exercised role-specific workflows locally; role permissions are also covered by backend tests. | PASS for exercised flows; not every permission combination was manually tested |
| Sale and cancellation | Created a one-unit test sale for a Hex Screw priced at ₱20, then cancelled that test order. | PASS — stock changed from 7 to 6, then returned to 7 |
| Insufficient stock | Tried to sell 8 units when 7 were available. | PASS — request was rejected with an availability message; no order was created |
| Attendance | Tested clock-in/out and an incorrect PIN. | PASS — clock-in/out worked; an incorrect PIN returned a forbidden response and did not sign the staff user out |
| Orders and reports | Checked order pagination and filtered the orders report for 2026-11-30. | PASS — two matching orders were returned |
| Activity log | Checked that authenticated API activity appeared and that the list paginated. | PASS — 58 entries were visible across 3 pages during the QA session |
| Receipt UI | Opened order details and confirmed the print-receipt control was present. | PARTIAL — browser print output was not independently verified |
| CSV export | Attempted to verify the browser download. | NOT VERIFIED — the browser automation timed out while waiting for the download event; CSV formatting has automated test coverage |

## Local API timing sample

Seven read-only endpoints were each sampled five times against the local app. All requests returned HTTP 200; the maximum observed response time per endpoint was below one second.

| Endpoint | Maximum observed |
|---|---:|
| `/api/health` | 368 ms |
| `/api/products` | 480 ms |
| `/api/orders` | 936 ms |
| `/api/reports/dashboard` | 713 ms |
| `/api/reports/sales` | 604 ms |
| `/api/reports/orders` | 914 ms |
| `/api/activity` | 932 ms |

These are small, local, single-user samples—not a load test, an availability measurement, or a measurement of a deployed service.

## Automated checks

The following checks passed in the project:

```text
Backend:        npm test                         11/11 passed
Shared schemas: npm --prefix shared test         3/3 passed
Syntax:         npm run check (from backend/)    passed
Frontend:       npm --prefix frontend run build  passed
Diff hygiene:   git diff --check                 passed
```

The frontend build emitted existing non-blocking Rollup/Zod annotation warnings.

## Data notes

- The test sale was cancelled and its inventory deduction was reversed. Cancellation/audit history is retained by design, so one or more QA-related cancelled orders and audit entries may remain in the assessment database.
- QA did not intentionally alter unrelated existing orders or disclose credentials. No secrets were included in this report or in the screenshots.
- Confirm the target database before any future write-based testing. Do not treat this report as confirmation that all temporary database records have been removed.

## Not verified / follow-up

- Vercel/Render deployment and end-to-end behavior on the hosted URLs.
- Supabase backup/PITR configuration, a restore rehearsal, and uptime alerting.
- Performance under concurrent users or on the target hosting plan.
- A successful browser CSV download and rendered print output.
- Whether the optional sample-data script populated the intended Supabase project with the expected row counts.

**Overall:** the tested local workflows and automated checks passed, with the partial and unverified items above. Deployment and operational readiness remain open.