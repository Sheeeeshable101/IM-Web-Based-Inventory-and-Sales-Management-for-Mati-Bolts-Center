# Mati Bolts Center — Inventory and Sales

An inventory and sales management system with role-specific admin, staff, and customer experiences, using a React frontend, an Express API, and the Supabase Data API.

## Requirements

- Node.js 22 or newer
- A Supabase project with its PostgreSQL database available to the backend

## Setup

1. In your Supabase project, enable the **Data API**. Back up existing data, then run `database/schema.sql`, `database/data-api-functions.sql`, and `database/seed.sql`, in that order. The schema migration renames existing ID/name/quantity columns to the final data-dictionary names without dropping the eight tables or their records, adds missing fields, and reapplies foreign-key actions. The seed script inserts four starter categories only. To enable customer support tickets, also run `database/support-tickets.sql` in the Supabase SQL Editor.
2. Install dependencies for `shared/`, `backend/`, and `frontend/` from the repository root, and create your local backend environment file:

   ```powershell
   npm run install:all
   Copy-Item backend\.env.example backend\.env
   ```

3. In `backend/.env`, set `SUPABASE_URL` to your project URL and `SUPABASE_SERVICE_ROLE_KEY` to the server-only secret/service-role key from **Project Settings → API Keys**. Keep this key private; never put it in frontend code or share it. The backend uses the Data API for all table access. Set a random `JWT_SECRET` of at least 32 characters and a unique initial admin password of at least 12 characters. PowerShell can generate a JWT secret with:

   ```powershell
   $bytes = New-Object byte[] 48
   [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   [Convert]::ToBase64String($bytes)
   ```

   Keep `SUPABASE_SERVICE_ROLE_KEY` and `JWT_SECRET` private, and do not commit `.env`. The schema enables row-level security and grants table access only to the backend's service role; the Data API functions are also restricted to that role.
4. Create the first administrator from the repository root:

   ```powershell
   npm run seed:users
   ```

5. For the assignment's sample-row requirement, run `database/for demo/assignment-sample-data.sql` in Supabase SQL Editor after creating an Admin account. Together with the four starter categories, it brings each of the seven non-account core tables to at least 10 rows, even on a clean database. It uses an existing active Admin/Staff for required foreign keys and does not create user accounts; the `user` table is intentionally excluded. Use this only in the database you intend to submit or demonstrate.

6. Run the app in development mode from the repository root:

   ```powershell
   npm run dev
   ```

   This starts the Express API in watch mode (`http://127.0.0.1:3000`) and the Vite React dev server (`http://127.0.0.1:5173`, proxying `/api` to the backend). Use `npm run dev:backend` or `npm run dev:frontend` if you want to run only one service.

   For a single-origin production build instead, run from the repository root:

   ```powershell
   npm run build
   npm start
   ```

   Open `http://localhost:3000`. The Express server serves the built frontend and API from one origin. For access from other computers, set `HOST=0.0.0.0` in `backend/.env`, allow the chosen port through the host firewall, and open the server's LAN address from those computers.

To check the JavaScript after setup, run `npm run check` from the repository root. Run `npm test` to verify backend role authorization and shared Zod validation. To rebuild the frontend later, run `npm run build`.

The Admin **Activity log** records authenticated API route, user, method, and response status without request bodies or credentials. For an existing Supabase project, run `database/add-activity-log.sql` in the SQL Editor before deploying the updated app. To measure the PDF's 3-second target against a running deployment, set `API_BASE_URL` and `API_TOKEN` in the local shell and run `npm run check:performance` from the repository root; it checks five requests per endpoint and fails if any exceeds 3 seconds.

Availability and recoverability require hosting configuration: configure a recurring Supabase backup/PITR option supported by your plan, store exports separately from the project, and rehearse a restore before relying on it. Configure an uptime monitor to poll `/api/health` and alert on failures. These are deployment controls, not settings this repository can activate.

> On Windows PowerShell, if `npm` is blocked by execution policy (`npm.ps1 cannot be loaded`), run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once in PowerShell (or run commands in Command Prompt / Git Bash).

The initial admin credentials are the values in `.env`; keep `.env` private and change the initial password after the first sign-in. Do not deploy with the example secret.

## Database model

The core normalized model uses these eight tables and data-dictionary fields: `category` (`category_id`, `category_name`, `description`), `product` (`product_id`, `product_name`, `description`, `size_spec`, `material`, `thread_type`, `grade_type`, `purchase_price`, `unit_price`, `stock_qty`, `reorder_level`, `active`, `category_id`, `supplier_id`), `supplier` (`supplier_id`, `supplier_name`, `contact_person`, `phone`, `email`, `address`), `customer` (`customer_id`, `customer_name`, `phone`, `address`), `user` (`user_id`, `full_name`, `username`, `password_hash`, `role`), `sales_order` (`order_id`, `order_date`, `subtotal_amount`, `discount_amount`, `tax_rate`, `tax_amount`, `total_amount`, `payment_method`, `customer_id`, `user_id`), `order_item` (`item_id`, `order_id`, `product_id`, `quantity`, `unit_price`, `subtotal`), and `stock_in` (`stock_in_id`, `product_id`, `supplier_id`, `user_id`, `quantity_added`, `date_received`, `cost_per_unit`). App-required fields such as SKU, customer email, account status, notes, and timestamps are retained as additional columns. Price changes are retained in `product_price_history`; inventory quantity changes are tracked in `stock_movement`; staff attendance extends the model with `staff_attendance_pin` and `staff_attendance`; authenticated API actions are recorded in `activity_log`.

The schema enforces the requested relationship rules: category updates cascade and category deletion is restricted while products exist; supplier/customer deletion sets their optional references to `NULL`; order and stock-in user references and product history references are restricted; and deleting an order cascades to its order items.

The inventory, customer catalog, sales product picker, stock-in product picker, order history, and activity log use server-side pagination; product pickers also use 300 ms debounced search. Product search is backed by a trigram index. Shared Zod schemas validate matching authentication, product, order, and stock-in forms and backend routes; the API accepts order quantities but never trusts client prices. Password hashes use bcrypt and the `password_hash` column is `varchar(255)`.

## Included workflows

- Admin accounts have full access, including user and category administration.
- Staff accounts can handle daily operations and reports, but cannot administer users/categories or delete records.
- Customers can sign up with required name, phone, email, address, username, and password, browse available products, place orders, view only their own order history, and update their contact profile.
- Customers can submit support tickets and chat two-way with staff; Admin and Staff manage tickets on a board across Unprocessed, Pending, and Finished stages, then stash finished tickets as printable support receipts. Run `database/support-tickets.sql` in Supabase before using this feature.
- Role-protected sign-in, customer registration, and administrator account management
- Product, category, supplier, and customer records
- Product specifications (size, material, thread, and grade), supplier contact person, customer address, and sales payment method
- Sales with server-side prices, discount and tax calculation, stock validation, and transactional stock deduction
- Transactional stock-in (with optional received date), manual stock adjustments, full `stock_movement` audit ledger, order status filtering, and cancellation with stock restoration
- Staff PIN clock-in/out, private staff history, and admin-wide attendance records; PINs are stored as hashes
- Admin-only activity log with actor usernames, actions, descriptions, related record IDs, and response statuses
- Dashboard, date-filtered daily/weekly/monthly sales, best-seller, order, supplier procurement, and low-stock reports, CSV exports, and print-ready reports and sales receipts

All protected API routes require a bearer token, and role permissions are enforced by the backend as well as the frontend. Public registration always creates a Customer account; customers cannot select an employee or administrator role. Customer orders are created as pending and are associated with the signed-in customer, and customers can only retrieve their own orders. Business calculations and inventory changes happen in the backend; the frontend never connects directly to Supabase. The service role key is used only by the backend and bypasses RLS, so it must remain server-side.

Attendance permissions are role-specific: staff set their own six-digit PIN and can clock in/out and view only their own records; admins can review all staff records; customers cannot access attendance. PINs are stored as bcrypt hashes and are never returned by the API.

The database defines 5 business functions (`fn_stock_status`, `fn_order_total`, `fn_daily_sales`, `fn_sales_report`, `fn_procurement_report`), 3 atomic transaction procedures (`txn_process_sale`, `txn_receive_stock`, `txn_cancel_sale`), 3 distinct stored procedures (`sp_update_order_status`—which calls `txn_cancel_sale` when cancelling—`sp_adjust_stock`, `sp_register_customer`), and 7 `trg_*` triggers (`trg_order_item_deduct_stock`, `trg_order_item_refresh_sales_total`, `trg_order_item_return_stock_on_delete`, `trg_stock_in_increment_stock`, `trg_sales_order_restore_on_cancel`, `trg_sales_order_restore_on_delete`, `trg_product_log_price_change`). Supabase Data API exposes functions rather than direct procedure calls, so the backend calls `api_*_via_procedure` RPC functions that invoke the matching `txn_*` / `sp_*` procedures with PostgreSQL `CALL`. These database calls are atomic and roll back completely on validation or stock errors.

Keep assignment deliverables and any completed report or presentation in your own backed-up storage; they are not part of this application repository.

## Frontend files

- `frontend/src/main.jsx` mounts the React application.
- `frontend/src/App.jsx` contains sign-in, navigation, shared dialogs, and API access.
- `frontend/src/pages.jsx` contains the dashboard, inventory, sales, orders, stock-in, contacts, reports, and user-management pages.
- `frontend/vite.config.js` configures the development server and API proxy.
- `frontend/css/` separates base styles, layout, components, and responsive rules.
