# Mati Bolts Center — Project Documentation

## 1. Project overview

Mati Bolts Center is an inventory, sales, and customer-order management application. It has a role-based web interface, a server-side API, and a PostgreSQL database hosted by Supabase.

The application supports three account roles:

- **Admin** — manages staff accounts and has access to business administration pages.
- **Staff** — handles daily inventory, sales, supplier, customer, order, and attendance work.
- **Customer** — browses available products, places orders, views their own orders, and manages their profile.

Suppliers are business records, not user accounts. The application does not currently have a supplier login or supplier portal.

## 2. Languages and technologies

| Technology | Where it is used |
|---|---|
| JavaScript (ES modules) | React frontend and shared validation schemas |
| JavaScript (CommonJS) | Node.js and Express backend |
| JSX | React page and component markup |
| CSS | Application layout, components, and responsive styles |
| HTML | Frontend entry document |
| SQL / PL/pgSQL | PostgreSQL schema, functions, procedures, views, and triggers |
| JSON | API request/response data and package/configuration files |

The application code is JavaScript; it does not use TypeScript.

### Main frameworks and packages

- **React** renders the browser interface.
- **Vite** builds the frontend and runs the frontend development server.
- **Node.js and Express** serve the API and production frontend.
- **Supabase JavaScript client** accesses the Supabase Data API from the backend.
- **PostgreSQL** stores application data and runs database business logic.
- **Zod** validates data using shared schemas in `shared/`.
- **bcryptjs** hashes and verifies account passwords and staff attendance PINs.
- **JSON Web Token (JWT)** provides signed login sessions.
- **Helmet** and **express-rate-limit** add HTTP security headers and request limits.

## 3. Application architecture

```text
Browser
  React UI (frontend/)
        |
        | HTTP requests to /api/*
        v
Express API (backend/)
  - verifies the signed-in user
  - checks role permissions
  - validates incoming data
  - applies business rules
        |
        | Supabase JavaScript client / Data API
        v
Supabase PostgreSQL
  - tables and relationships
  - functions and procedures
  - inventory and order triggers
```

In production, Express serves both the built React application and `/api` endpoints from the same origin. During frontend development, Vite serves the UI and proxies `/api` requests to the Express server on port 3000.

The browser does not connect directly to Supabase. The Supabase service-role key is used only by the backend. Since this key bypasses Row Level Security, backend authentication and role checks are essential and must not be bypassed.

## 4. Frontend

### Main frontend files

- `frontend/src/main.jsx` mounts the React application and imports the CSS.
- `frontend/src/App.jsx` handles login state, role-based page selection, navigation, shared API requests, dialogs, and notifications.
- `frontend/src/pages.jsx` contains the application pages and shared interface components.
- `frontend/css/base.css` defines base styles and visual variables.
- `frontend/css/layout.css` defines the sidebar, top bar, and main page layout.
- `frontend/css/components.css` defines forms, tables, panels, and page components.
- `frontend/css/responsive.css` adapts the interface for smaller screens.
- `frontend/vite.config.js` configures Vite and its `/api` development proxy.

### Shared sign-in and public pages

- **Sign in** — authenticates an existing account.
- **Customer registration** — allows a visitor to create a Customer account. Public registration cannot create Staff or Admin accounts.

### Admin pages

Admin navigation includes:

1. **Dashboard** — sales and inventory summary, replenishment priorities, readiness indicators, quick links, and recent orders.
2. **Reports** — date-filtered daily, weekly, and monthly sales totals (including subtotal, discounts, and tax), best sellers, order reporting, supplier procurement history, low-stock reporting, CSV exports, and print-ready reports.
3. **Catalog & stock** — product inventory, specifications, descriptions, active/inactive catalog status, reorder levels, Admin-only purchase costs, search, category/low-stock/inactive filtering, product CRUD, manual stock adjustments, and Admin-only product deletion.
4. **New sale** — creates a sale, chooses a customer or walk-in, selects products and quantities, optionally applies a discount and tax rate (recalculated server-side), and records the payment method and order status.
5. **Orders** — views and status-filters orders, opens order details with subtotal/discount/tax/total breakdowns, prints sales receipts, completes pending orders, and cancels eligible orders.
6. **Stock-in** — records product deliveries with supplier, quantity, unit cost, optional received date, and notes, with supplier filtering.
7. **Stock movements** — paginated inventory movement ledger (`stock_movement`) tracking sales, stock-ins, order cancellations, and manual bin adjustments with CSV export.
8. **Attendance** — reviews staff attendance records.
9. **Categories** — lets an Admin add, edit, and delete categories. The database prevents deletion while products still use a category.
10. **Suppliers** — views, adds, and edits supplier records; deletion is Admin-only.
11. **Customers** — views, adds, and edits customer records; deletion is Admin-only.
12. **Team & access** — creates, updates, and removes user accounts, subject to database relationships.
13. **Activity log** — lets Admins review authenticated API actions, actor usernames, descriptions, related record IDs, and response statuses, with method filtering. Request bodies and credentials are not stored.

### Staff pages

Staff navigation includes:

- Dashboard
- Reports
- Inventory
- New sale
- Orders
- Stock-in
- Stock movements
- Attendance
- Suppliers
- Customers

Staff can perform the daily work above but do not have Admin-only category and user administration. Destructive actions such as deleting product, supplier, and customer records are restricted to Admin.

### Customer pages

Customer navigation includes:

- **Shop** — searches the available product catalog and submits an order to the store.
- **My orders** — views only the signed-in Customer’s orders and details.
- **My profile** — edits contact details.

The customer workspace badge displays **Customer**. Customers cannot access staff or Admin pages.

## 5. Backend and API

### Backend files

- `backend/src/server.js` creates the Express server, configures security middleware, exposes health checks, mounts the API, and serves the production frontend.
- `backend/src/db.js` creates the Supabase client and provides database-query helpers.
- `backend/src/routes/api.js` mounts API route modules.
- `backend/src/routes/` contains the endpoint handlers.
- `backend/src/middleware/auth.js` verifies bearer JWTs and loads the current active user.
- `backend/src/middleware/roles.js` contains Admin, Staff, and Customer permission checks.
- `backend/scripts/seed-users.js` creates the initial Admin account using private environment settings.
- `backend/test/authorization.test.js` tests role permissions.

### API overview

All API paths below are prefixed with `/api`.

| Feature | Endpoints |
|---|---|
| Health | `GET /health` |
| Authentication | `POST /auth/login`, `POST /auth/register` |
| Products | `GET /products`, `POST /products`, `PUT /products/:id`, `DELETE /products/:id` |
| Categories | `GET /categories`, `POST /categories`, `PUT /categories/:id`, `DELETE /categories/:id` |
| Suppliers | `GET /suppliers`, `POST /suppliers`, `PUT /suppliers/:id`, `DELETE /suppliers/:id` |
| Customers | `GET /customers`, `POST /customers`, `PUT /customers/:id`, `DELETE /customers/:id` |
| Orders | `GET /orders`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id/status` |
| Stock-in | `GET /stock-in`, `POST /stock-in` |
| Stock movements | `GET /stock-movements`, `POST /stock-movements/adjust` |
| Reports | `GET /reports/dashboard`, `GET /reports/low-stock`, `GET /reports/sales`, `GET /reports/orders`, `GET /reports/procurement` |
| Users | `GET /users`, `POST /users`, `PUT /users/:id`, `DELETE /users/:id` |
| Activity | `GET /activity` (Admin only) |
| Attendance | `GET /attendance`, `PUT /attendance/pin`, `POST /attendance/clock-in`, `POST /attendance/clock-out` |
| Customer profile | `GET /customer/profile`, `PUT /customer/profile` |

Protected API calls require an `Authorization: Bearer <token>` header. The API rechecks that the user exists and is active, then applies role-based authorization. Login requests and attendance PIN operations are rate-limited.

## 6. Database and data model

The database uses PostgreSQL hosted by Supabase. The eight core tables are:

1. `category` — product categories.
2. `product` — product code, name, category, supplier, specifications, selling price, stock quantity, and reorder level.
3. `supplier` — supplier contact information.
4. `customer` — customer contact information.
5. `user` — usernames, password hashes, roles, active status, and optional customer account link.
6. `sales_order` — order date, customer, staff user, payment method, total, and status.
7. `order_item` — product, quantity, sale-time price snapshot, and line subtotal.
8. `stock_in` — received quantity, supplier, recording staff user, cost per unit, date, and notes.

Additional tables support:

- `product_price_history` — records old and new prices and change metadata.
- `stock_movement` — records every inventory quantity change (`Stock-in`, `Sale`, `Order Cancelled`, `Adjustment`, `Order Adjustment`, `Order Reversal`) with `reference_type` (`sales_order`, `stock_in`, `manual_adjustment`), before/after stock, actor, reference ID, and reason. Both `stock_movement_movement_type_check` and `stock_movement_reference_type_check` are idempotently enforced by `database/schema.sql`.
- `staff_attendance_pin` — stores staff PIN hashes.
- `staff_attendance` — stores time-in and time-out records.
- `activity_log` — stores authenticated account, actor username, semantic action, description, related record ID, API route template, method, response status, and timestamp. It intentionally excludes request bodies, passwords, PINs, and IP addresses.

The low-stock view is `v_low_stock`. Relationships and deletion rules are defined in `database/schema.sql`.

Order history and the Admin activity log use server-side pagination. The application has a `/api/health` readiness check and `backend/scripts/check-performance.js` measures the main API workflows against the PDF's 3-second target. Run `npm run check:performance` from `backend/` with `API_BASE_URL` and an Admin/Staff `API_TOKEN` set in the local environment; results depend on the deployed host, database, network, and dataset.

Backups and uptime cannot be guaranteed by application code alone. Configure scheduled backups or point-in-time recovery according to the Supabase project's plan, keep a separate export, periodically rehearse a restore, and configure an external monitor to poll `/api/health`. Record actual latency, availability, and restore-test evidence for the environment being assessed.

For an existing database, apply `database/add-activity-log.sql` in Supabase SQL Editor before deploying the updated backend. New database installations also receive this table from `database/schema.sql`.

### Database routines

The database defines business functions including:

- `fn_stock_status`
- `fn_order_total`
- `fn_daily_sales`
- `fn_sales_report`
- `fn_procurement_report`

It also provides distinct transaction procedures (`txn_*`), stored procedures (`sp_*`), and triggers (`trg_*`):

- **Transactions (`txn_*`):** `txn_process_sale`, `txn_receive_stock`, `txn_cancel_sale`
- **Stored procedures (`sp_*`):** `sp_update_order_status` (calls `txn_cancel_sale` on cancellation), `sp_adjust_stock`, `sp_register_customer`
- **Triggers (`trg_*`):** `trg_order_item_deduct_stock`, `trg_order_item_refresh_sales_total`, `trg_order_item_return_stock_on_delete`, `trg_stock_in_increment_stock`, `trg_sales_order_restore_on_cancel`, `trg_sales_order_restore_on_delete`, `trg_product_log_price_change`

Supabase Data API exposes functions to the backend rather than direct procedure calls. For sales, status updates, cancellations, stock-in, stock adjustments, and customer registration, the backend calls `api_*_via_procedure` RPC functions, each invoking its matching `txn_*` or `sp_*` procedure with `CALL`.

### Inventory and order integrity

- Order creation accepts product IDs and quantities; the database reads and snapshots the current price. Client-supplied prices are not trusted.
- Order item triggers validate stock and update inventory as part of the database transaction.
- Stock-in triggers add received quantity to product stock.
- Cancelling an order restores its stock through database logic. Order status is constrained to `Pending`, `Completed`, or `Cancelled`.
- Product price updates are recorded in price history.
- Shared Zod schemas validate supported form and API inputs before database operations.

### Transaction map and verification

| Transaction | Application operation | Database effects | Failure/rollback case |
|---|---|---|---|
| Sale creation | `POST /api/orders` | Creates the order and its line items, calculates totals, and deducts stock. The operation is one atomic database call. | An invalid product or insufficient stock raises an error; no order or partial stock deduction is committed. |
| Stock receiving | `POST /api/stock-in` | Inserts a stock-in record; the trigger increases product stock. | Invalid quantity, cost, or product raises an error and leaves stock unchanged. |
| Order cancellation | `PATCH /api/orders/:id/status` with `Cancelled` | Changes status and restores each item's stock through the cancellation trigger. | A missing or already-cancelled order fails without a partial status or inventory update. |

`database/for demo/transaction-evidence.sql` uses a temporary table to show explicit `BEGIN`, `COMMIT`, and `ROLLBACK` results without changing application data. For application evidence, run the test cases below in the assessment database and capture before/after screenshots; do not claim those screenshots until the tests are actually run.

| Test | Action | Expected result |
|---|---|---|
| TX-01 | Place a valid sale for an available product. | Order and item rows appear; stock decreases by the ordered quantity. |
| TX-02 | Attempt to sell more than the available quantity. | The API reports insufficient stock; no order is created and stock is unchanged. |
| TX-03 | Record a valid stock-in. | A receipt row appears and stock increases by its quantity. |
| TX-04 | Cancel an eligible order. | Status becomes `Cancelled` and stock is restored once. |
| TX-05 | Run `database/for demo/transaction-evidence.sql`. | The commit probe count is 1 and rollback probe count is 0. |

## 7. Typical workflows

### Initial setup

1. Enable the Supabase Data API.
2. Back up existing data if the database is already in use.
3. Run `database/schema.sql`, then `database/data-api-functions.sql`, then `database/seed.sql` in the Supabase SQL editor. The seed script inserts four starter categories only; it does not add demo users, customers, products, orders, or stock-in records.
4. Install project dependencies and configure `backend/.env`.
5. Create the first Admin account with the seed script.
6. To meet the assignment's sample-row requirement, run `database/for demo/assignment-sample-data.sql` in the assessment database. Together with the four starter categories, it brings each of the seven non-account core tables to at least 10 rows even on a clean database. It uses an existing active Admin/Staff account only for required foreign keys; it does not create accounts, and the `user` table is intentionally excluded.
7. Run `database/for demo/transaction-evidence.sql` in SQL Editor to capture the isolated commit/rollback result.
8. Build the React frontend and start Express.

Keep assignment deliverables and any completed report or presentation in your own backed-up storage; they are not part of this application repository. Capture transaction evidence only after running the tests against the assessment database; do not present expected results as live database evidence.

### Staff setup

1. An Admin creates the Staff login in **Team & access**.
2. The Staff member signs in with their username and password.
3. The Staff member opens **Attendance** and sets a six-digit attendance PIN.
4. The Staff member uses that PIN to clock in and out.

### Inventory and receiving

1. Staff or Admin creates a product with its unique Stock Keeping Unit, category, specifications, supplier, and selling price.
2. Starting or replenishment stock is recorded from **Stock-in** with a received quantity and unit cost.
3. Stock-in is persisted through the API and database logic updates product stock.
4. Inventory search supports debounced text search and server-side pagination.

### Sale and order handling

1. Staff selects product quantities, customer (or walk-in), payment method, and order status.
2. The API validates the request and submits it to the database.
3. The database validates available stock, reads the authoritative selling price, stores order-item price snapshots, updates totals, and adjusts stock transactionally.
4. Staff can complete pending orders or cancel orders. Cancellation restores stock.

### Customer ordering

1. A visitor registers through the customer sign-up flow.
2. A Customer searches the public catalog and adds available products to a cart.
3. The app creates the Customer’s order as `Pending`; it is associated with that Customer account.
4. The Customer can view only their own orders and update their profile.

## 8. Search, validation, and performance

- Product and order lists use server-side pagination, normally 25 records per page.
- Search input is debounced by 300 milliseconds.
- Product search uses a PostgreSQL trigram index.
- Zod schemas are shared between the browser and backend for matching validation.
- Stock and price decisions remain server/database responsibilities.

## 9. Security notes

- Keep `backend/.env` private and never commit or share it.
- The service-role key and JWT secret must remain server-side; do not use them in Vite environment variables or frontend code.
- The `.gitignore` excludes local environment files. This prevents accidental future staging but does not erase any secret already present in Git history.
- If a secret was ever pushed, rotate or revoke it at its provider, update the local environment, and restart the backend.
- Passwords and attendance PINs are stored as bcrypt hashes, not plaintext.
- The service role bypasses Supabase Row Level Security; Express authentication and role checks protect application routes.
- JWTs expire after eight hours by default (`JWT_EXPIRES_IN` can override this).

## 10. Installation and running locally

Use Node.js 22 or newer for the full application. In VS Code, open a PowerShell terminal at the repository root.

### Prepare the database

In Supabase SQL Editor, run the three SQL files in this order:

```text
database/schema.sql
database/data-api-functions.sql
database/seed.sql
database/for demo/assignment-sample-data.sql  # optional assignment data; run after creating an Admin
database/for demo/transaction-evidence.sql    # isolated commit/rollback proof
```

Back up existing database data before applying schema updates.

### Install dependencies and configure the backend

From the repository root:

```powershell
npm run install:all
Copy-Item backend\.env.example backend\.env
```

Edit `backend/.env` locally. Set the Supabase project URL, the server-only service-role key, a random `JWT_SECRET` of at least 32 characters, and the initial Admin seed values. The seed Admin password must be at least 12 characters. Do not send these values in chat or commit them.

Create the first Admin account:

```powershell
npm run seed:users
```

Build the frontend and start the production application from the repository root:

```powershell
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000). Keep the terminal open while using the app. In Windows PowerShell, if `npm` is blocked by execution policy (`npm.ps1 cannot be loaded`), run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once in PowerShell (or run the commands in Command Prompt / Git Bash).

### Development mode

Start both the backend (watch mode) and Vite frontend dev server together from the repository root:

```powershell
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). Vite proxies `/api` requests to the backend on port 3000. You can also start only one service with `npm run dev:backend` or `npm run dev:frontend`.

## 11. Tests and checks

From the repository root:

```powershell
npm test
npm run check
npm run build
```

The health endpoint is `GET http://localhost:3000/api/health`. A successful response indicates that the backend can query Supabase.

## 12. Project structure

```text
.
├── backend/
│   ├── scripts/               # Initial Admin setup
│   ├── src/
│   │   ├── middleware/        # Authentication and role checks
│   │   ├── routes/            # Express API route modules
│   │   ├── utils/             # Backend helper functions
│   │   ├── db.js              # Supabase client
│   │   └── server.js          # Express server
│   └── test/                  # Backend authorization tests
├── database/
│   ├── schema.sql                             # Tables, relationships, constraints, indexes, and RLS policies
│   ├── seed.sql                               # Starter categories
│   ├── data-api-functions.sql                 # API functions, txn_*, sp_*, trg_*, and fn_* routines
│   ├── IM101_Team09_Database.sql              # Consolidated IM101 database submission script
│   └── for demo/
│       ├── assignment-sample-data.sql         # Sample rows (>=10) for the seven core business tables
│       ├── supabase-documentation-queries.sql # Step-by-step Supabase SQL Editor proof playbook
│       └── transaction-evidence.sql           # Isolated SQL commit/rollback demonstration
├── docs/
│   ├── build-documentation.mjs                # Automated FINESSE-style HTML/PDF documentation generator
│   ├── IM101_Team09_Documentation.pdf         # Final IM101 Team09 Documentation PDF (with embedded live proofs)
│   ├── IM101_Team09_ERD.pdf                   # Vector 13-table 3NF ERD export
│   └── assets/                                # Supabase schema, routines, table, and CV photo assets
├── screeshots/                                # Live Supabase SQL Editor & Table Editor proof screenshots
├── frontend/
│   ├── css/                   # Base, layout, component, responsive styles
│   └── src/                   # React entry point, app shell, and pages
├── package.json               # Root npm scripts (dev, start, build, test, check)
├── scripts/
│   └── dev.js                 # Concurrent backend + frontend development runner
└── shared/
    ├── schemas.js             # Shared Zod validation
    └── test/                  # Shared schema tests
```

## 13. Current scope notes

### Implementation status

Core application coding for the full functional specification and live 13-table Supabase database schema is complete, all automated suites pass (15/15 backend, 4/4 shared, 22/22 syntax checks, 130-module Vite build), and live Supabase QA has verified ≥10 sample records across all 7 main tables plus live execution of all `txn_*`, `sp_*`, `trg_*`, `fn_*`, and `SAVEPOINT` proofs (embedded in `docs/IM101_Team09_Documentation.pdf`). Remaining operational items (hosted deployment, backup/restore rehearsal, and optional live UI click-through captures) are tracked in [QA.md](./QA.md).

- Suppliers are managed by Staff and Admin as records; they do not have sign-in accounts.
- Categories support full Admin CRUD (list, add, edit, and delete when unused by products).
- Product `purchase_price` is restricted to Admin users in both API responses and edits.
- Customer self-registration always creates a Customer account.
- This document describes the current code structure and setup; re-run `database/schema.sql` and `database/data-api-functions.sql` in Supabase SQL Editor when upgrading an existing database.
