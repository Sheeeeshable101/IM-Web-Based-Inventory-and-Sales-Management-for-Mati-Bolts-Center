# Mati Bolts Center — Project Documentation

## 1. Project overview

Mati Bolts Center is an inventory, sales, and customer-order management application. It has a role-based web interface, a server-side API, and a PostgreSQL database hosted by Supabase.

The application supports three account roles:

- **Admin** — manages staff accounts and has access to business administration pages.
- **Staff** — handles daily inventory, sales, supplier, customer, order, and attendance work.
- **Customer** — browses available products, places orders, views their own orders, manages their profile, and can view the About Us placeholder.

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
2. **Reports** — sales and low-stock reporting.
3. **Catalog & stock** — product inventory, specifications, search, category filtering, low-stock filtering, product creation and editing, and Admin-only product deletion. Stock quantity changes are recorded through Stock-in.
4. **New sale** — creates a sale, chooses a customer or walk-in, selects products and quantities, and records the payment method and order status.
5. **Orders** — views orders, opens order details, completes pending orders, and cancels eligible orders.
6. **Stock-in** — records product deliveries and their supplier, quantity, unit cost, and notes.
7. **Attendance** — reviews staff attendance records.
8. **Categories** — lists categories and lets an Admin add categories.
9. **Suppliers** — views, adds, and edits supplier records; deletion is Admin-only.
10. **Customers** — views, adds, and edits customer records; deletion is Admin-only.
11. **Team & access** — creates, updates, and removes user accounts, subject to database relationships.

### Staff pages

Staff navigation includes:

- Dashboard
- Reports
- Inventory
- New sale
- Orders
- Stock-in
- Attendance
- Suppliers
- Customers

Staff can perform the daily work above but do not have Admin-only category and user administration. Destructive actions such as deleting product, supplier, and customer records are restricted to Admin.

### Customer pages

Customer navigation includes:

- **Shop** — searches the available product catalog and submits an order to the store.
- **My orders** — views only the signed-in Customer’s orders and details.
- **My profile** — edits contact details.
- **About Us** — a simple placeholder page. Add the store’s final About Us content in `frontend/src/pages.jsx` when it is ready.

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
| Categories | `GET /categories`, `POST /categories` |
| Suppliers | `GET /suppliers`, `POST /suppliers`, `PUT /suppliers/:id`, `DELETE /suppliers/:id` |
| Customers | `GET /customers`, `POST /customers`, `PUT /customers/:id`, `DELETE /customers/:id` |
| Orders | `GET /orders`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id/status` |
| Stock-in | `GET /stock-in`, `POST /stock-in` |
| Reports | `GET /reports/dashboard`, `GET /reports/low-stock`, `GET /reports/sales` |
| Users | `GET /users`, `POST /users`, `PUT /users/:id`, `DELETE /users/:id` |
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
- `staff_attendance_pin` — stores staff PIN hashes.
- `staff_attendance` — stores time-in and time-out records.

The low-stock view is `v_low_stock`. Relationships and deletion rules are defined in `database/schema.sql`.

### Database routines

The database defines business functions including:

- `fn_stock_status`
- `fn_order_total`
- `fn_daily_sales`
- `fn_sales_report`

It also provides stored procedures:

- `sp_create_order`
- `sp_update_order_status`
- `sp_cancel_order`
- `sp_record_stock_in`

Supabase Data API calls use the corresponding `api_*` PostgreSQL functions, since the frontend/backend RPC integration exposes functions. The procedures provide database-callable procedure equivalents.

### Inventory and order integrity

- Order creation accepts product IDs and quantities; the database reads and snapshots the current price. Client-supplied prices are not trusted.
- Order item triggers validate stock and update inventory as part of the database transaction.
- Stock-in triggers add received quantity to product stock.
- Cancelling an order restores its stock through database logic. Order status is constrained to `Pending`, `Completed`, or `Cancelled`.
- Product price updates are recorded in price history.
- Shared Zod schemas validate supported form and API inputs before database operations.

## 7. Typical workflows

### Initial setup

1. Enable the Supabase Data API.
2. Back up existing data if the database is already in use.
3. Run `database/schema.sql`, then `database/seed.sql`, then `database/data-api-functions.sql` in the Supabase SQL editor.
4. Install project dependencies and configure `backend/.env`.
5. Create the first Admin account with the seed script.
6. Build the React frontend and start Express.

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

- Product lists use server-side pagination, normally 25 products per page.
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
database/seed.sql
database/data-api-functions.sql
```

Back up existing database data before applying schema updates.

### Install dependencies and configure the backend

From the repository root:

```powershell
npm.cmd --prefix shared install
cd backend
npm.cmd install
Copy-Item .env.example .env
```

Edit `backend/.env` locally. Set the Supabase project URL, the server-only service-role key, a random `JWT_SECRET` of at least 32 characters, and the initial Admin seed values. The seed Admin password must be at least 12 characters. Do not send these values in chat or commit them.

Create the first Admin account:

```powershell
npm.cmd run seed:users
```

Build the frontend:

```powershell
npm.cmd --prefix ..\frontend install
npm.cmd --prefix ..\frontend run build
```

Start the application from the `backend` folder:

```powershell
npm.cmd start
```

Open [http://localhost:3000](http://localhost:3000). Keep the terminal open while using the app. In PowerShell, use `npm.cmd` if the `npm` PowerShell script is blocked by the local execution policy.

### Development mode

Run the backend in one terminal:

```powershell
cd backend
npm.cmd start
```

Run Vite in a second terminal:

```powershell
cd frontend
npm.cmd run dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). Vite proxies `/api` requests to the backend on port 3000.

## 11. Tests and checks

From the `backend` folder:

```powershell
npm.cmd test
npm.cmd run check
```

From the repository root, test shared validation:

```powershell
npm.cmd --prefix shared test
```

Build the frontend from the `frontend` folder:

```powershell
npm.cmd run build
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
│   ├── schema.sql             # Tables, relationships, indexes, and policies
│   ├── seed.sql               # Starter categories
│   └── data-api-functions.sql # API functions, procedures, and triggers
├── frontend/
│   ├── css/                   # Base, layout, component, responsive styles
│   └── src/                   # React entry point, app shell, and pages
└── shared/
    ├── schemas.js             # Shared Zod validation
    └── test/                  # Shared schema tests
```

## 13. Current scope notes

- The About Us page is a placeholder for future store information.
- Suppliers are managed by Staff and Admin as records; they do not have sign-in accounts.
- Categories can be listed and added in the current UI. Category editing and deletion are not currently exposed there.
- Customer self-registration always creates a Customer account.
- This document describes the current code structure and setup; it does not claim that every feature has been manually tested against every possible production dataset.
