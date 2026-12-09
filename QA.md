# Mati Bolts Center QA Report

## Summary

The application passed all automated test suites, syntax checks, production bundling, **full live Supabase execution QA**, and **full live Chrome web-application UI click-through QA** across Admin and Customer roles, all 13 tables, 7 triggers (`trg_*`), 3 atomic transactions (`txn_*`), 3 distinct stored procedures (`sp_*`), 5 non-trigger functions (`fn_*`), and `BEGIN`/`SAVEPOINT`/`ROLLBACK TO SAVEPOINT`/`COMMIT` controls. Live QA caught and resolved **4 real bugs** (2 frontend UI bugs and 2 live PostgreSQL `stock_movement` constraint bugs) and embedded all **24 live proof screenshots** (13 Supabase SQL/Table Editor captures + 11 live Web App Admin & Customer UI captures — zero remaining placeholders) directly into `docs/IM101_Team09_Documentation.pdf`.

| Area | Result |
|---|---|
| Backend automated tests (`npm --prefix backend test`) | PASS — 15/15 tests |
| Shared-schema Zod tests (`npm --prefix shared test`) | PASS — 4/4 tests |
| Backend syntax checks (`npm --prefix backend run check`) | PASS — 22/22 files |
| Frontend Vite production build (`npm --prefix frontend run build`) | PASS — 130 modules |
| Express boot, Helmet headers, SPA & React DOM render | PASS |
| Auth guards & validation (12 protected routes + login) | PASS — all protected endpoints return HTTP 401 |
| Live Supabase sample data volume (≥10 rows/main table) | PASS — all 7 core business tables ≥10 rows |
| Live Supabase triggers (`information_schema.triggers`) | PASS — all 7 `trg_*` triggers active & verified |
| Live Supabase transactions (`txn_*`) & `SAVEPOINT` | PASS — COMMIT, ROLLBACK (`P0001`), and `ROLLBACK TO SAVEPOINT` verified live |
| Live Supabase stored procedures (`sp_*`) & functions (`fn_*`) | PASS — all 3 `sp_*` and 5 `fn_*` verified live |
| Embedded Supabase documentation proof screenshots | PASS — all 13 live SQL Editor & Table Editor captures embedded in PDF |
| Live browser click-through UI QA & screenshots (`http://localhost:3000`) | PASS — all 11 Admin & Customer UI flows verified (0 uncaught JS errors) and embedded in PDF |
| Hosted deployment, recovery, and uptime | NOT VERIFIED |

## Live Supabase Transaction & Stock Audit Proof Chain

During live QA on `SAMPLE-BOLT-001` (`product_id = 14`, `unit_price = 24.00`), the full stock lifecycle executed atomically end-to-end with zero drift:

1. **Seed + Initial Order + Initial Stock-in:** `100 -> 98 (-2 Sale) -> 108 (+10 Stock-in)`
2. **`txn_process_sale` (COMMIT, order `#26`):** Qty `2`, discount `₱10.00`, `12%` VAT (`₱4.56`), total `₱42.56` → `stock_qty` `108 -> 106` (`movement_id = 22`, `Sale`)
3. **`txn_process_sale` (ROLLBACK):** Requested `99,999` units → `ERROR: P0001: Not enough stock for Sample Hex Bolt M10 x 40. Available: 106.` → `0` rows inserted, `stock_qty` unchanged at `106`
4. **`BEGIN` / `SAVEPOINT` / `ROLLBACK TO SAVEPOINT` / `COMMIT`:** Valid `+5` delivery (`stock_in_id = 24`) committed while erroneous `+500` batch rolled back to `sp_after_confirmed_delivery` → `stock_qty` `106 -> 111` (`movement_id = 23`, `Stock-in`)
5. **`sp_update_order_status(26, 'Cancelled', 1)` → `txn_cancel_sale`:** Order `#26` set to `Cancelled`; `trg_sales_order_restore_on_cancel` restored `+2` → `stock_qty` `111 -> 113` (`movement_id = 25`, `Order Cancelled`)
6. **`sp_adjust_stock(14, 1, 2, 'Cycle count audit adjustment (+2)')`:** Updated stock `+2` → `stock_qty` `113 -> 115` (`movement_id = 27`, `Adjustment`, `manual_adjustment`)
7. **Analytical Functions (`fn_*`):** `fn_stock_status` returned `In stock` and `Low stock` (`SAMPLE-MEASURE-001` 9/12, `SAMPLE-ROD-001` 13/15); `fn_sales_report` returned `all_time_sales_php = 652.00`; `fn_procurement_report` returned `all_time_procurement_php = 1612.50`.

## Live Browser Click-Through UI QA (`http://localhost:3000`)

Executed end-to-end across Admin and Customer sessions in Google Chrome (`1440×900` / `1680×980`) with **zero uncaught JavaScript/React errors**:

1. **Admin Dashboard & Inventory Catalog (`ui-01`, `ui-02`):** Verified 11 products, 878 total units in stock, 2 low-stock replenishment alerts (`SAMPLE-MEASURE-001` 9/12, `SAMPLE-ROD-001` 13/15), and Admin-only `COST` (`purchase_price`) column.
2. **POS Sale COMMIT & Printable Receipt (`fig06`, `ui-03`):** Completed Order `#28` (`Sample Customer 01`, `1 × SAMPLE-BOLT-001 @ ₱24.00`, `₱2.00` discount, `12%` VAT `₱2.64` → server-verified total **`₱24.64`**); verified Printable Receipt modal and stock decrement `115 → 114`.
3. **POS Sale ROLLBACK (`fig07`):** Verified client-side quantity guard AND live concurrency test submitting `115` units against `114` available → server returned **HTTP 409 Conflict** (`txn_process_sale` ROLLBACK) with red toast `"Not enough stock for Sample Hex Bolt M10 x 40. Available: 114."` and zero orphan records.
4. **Stock-in Delivery (`fig08`):** Recorded `+1` delivery (`stock_in #26`, `Sample Supplier 01`, `₱16.00/unit`); `ProductPicker` refreshed immediately `114 → 115 available`.
5. **Order Cancellation (`fig09`):** Cancelled Order `#28` (`sp_update_order_status` → `txn_cancel_sale`); status updated to `Cancelled` badge and stock restored `115 → 116`.
6. **Manual Stock Adjustment (`fig10`):** Submitted `-1` adjustment (`sp_adjust_stock`, reason `"UI QA cycle count reconciliation"`); stock returned cleanly to `115`, with Stock Movements ledger showing `Adjustment`, `Order Cancelled`, `Stock-in`, and `Sale` badges.
7. **Reports & Activity Log (`fig11`, `fig12`):** Verified Sales Report (`10` completed orders, `₱652.00`), Top 10 Best Sellers, Procurement summary (`14` deliveries, `101` units, `₱1,628.50`), Low-Stock alerts, and authenticated `POST` audit log (`ADJUST_STOCK #14 201`, `RECORD_STOCK_IN #26 201`, `CREATE_ORDER 409`, `CREATE_ORDER #28 201`, `Login 200`, `Register 201`).
8. **Customer Registration & Field-Level RBAC (`ui-04`):** Registered `demo_customer_qa` via public sign-up (`POST /api/auth/register` → `201`), verified Customer sidebar isolation (`Shop`, `My orders`, `My profile`, `Log out`), confirmed `GET /api/products` strips `purchase_price`, exact `stock_qty`, and `reorder_level` server-side, and verified isolated `My orders` view.
9. **Non-Blocking Polish Notes Logged:** Missing `/favicon.ico` (404), narrow-viewport cell wrapping on Catalog `PRICE`/`STATUS` at 1440px (clean at 1680px), and `timestamp` vs `timestamptz` display offset between `Orders`/`Stock-in` and `Stock movements`/`Activity log`.

## Bugs Caught & Fixed During QA

1. **Legacy `stock_movement_movement_type_check` on live Supabase:** A prior schema version restricted `stock_movement.movement_type` to legacy values, blocking every `Sale`, `Stock-in`, `Order Cancelled`, and `Adjustment` trigger insert. Dropped and upgraded the check constraint live on Supabase and added idempotent DDL upgrades to `database/schema.sql`, `database/IM101_Team09_Database.sql`, and `database/for demo/supabase-documentation-queries.sql`.
2. **Legacy `stock_movement_reference_type_check` on live Supabase:** Allowed only `'sales_order'` and `'stock_in'`, blocking `sp_adjust_stock` (`'manual_adjustment'`). Dropped and upgraded live on Supabase and synced into all schema scripts.
3. **Stale stock count in `ProductPicker` (`frontend/src/pages.jsx`):** Added `refreshKey` prop wired to `StockInPage` and `StockMovementsPage` plus immediate selected-product stock refresh on Stock-in.
4. **Multi-word status badge styling (`frontend/src/pages.jsx`, `frontend/css/components.css`):** Hyphenated badge CSS class tokens and added explicit styling for `.in-stock`, `.low-stock`, `.out-of-stock`, `.order-cancelled`, `.order-adjustment`, and `.order-reversal`.

## Live Supabase Row-Count Audit (Post-Seed & Post-QA)

| Table | Live Rows | Rubric Status |
|---|---:|---|
| `category` | 10 | MEETS ≥10 REQ |
| `supplier` | 11 | MEETS ≥10 REQ |
| `customer` | 15 | MEETS ≥10 REQ |
| `product` | 11 | MEETS ≥10 REQ |
| `sales_order` | 15 | MEETS ≥10 REQ |
| `order_item` | 15 | MEETS ≥10 REQ |
| `stock_in` | 13 | MEETS ≥10 REQ |
| `stock_movement` | 24 | Populated live (`Sale`, `Stock-in`, `Order Cancelled`, `Adjustment`) |
| `user` | 7 | Active Admin, Staff, and Customer accounts (bcrypt hashed) |
| `product_price_history` | 1 | Populated by `trg_product_log_price_change` |
| `staff_attendance_pin` | 1 | Active bcrypt PIN record |
| `staff_attendance` | 1 | Verified Staff shift log |
| `activity_log` | 532+ | Active authenticated API audit trail |

## Automated Checks & Local Timing Baseline

```text
Backend tests:  npm.cmd --prefix backend test       15/15 passed
Shared schemas: npm.cmd --prefix shared test        4/4 passed
Syntax check:   npm.cmd --prefix backend run check  22/22 files passed
Frontend build: npm.cmd --prefix frontend run build 130 modules built cleanly
```

Local single-user read endpoint timings (5 samples × 7 routes, target `< 3,000 ms`): `/api/health` 368 ms, `/api/products` 480 ms, `/api/reports/sales` 604 ms, `/api/reports/dashboard` 713 ms, `/api/reports/orders` 914 ms, `/api/activity` 932 ms, `/api/orders` 936 ms.
