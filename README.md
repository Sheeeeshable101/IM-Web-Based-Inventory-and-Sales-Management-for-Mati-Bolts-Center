# Mati Bolts Center — Inventory and Sales

An inventory and sales management system with role-specific admin, staff, and customer experiences, using a React frontend, an Express API, and the Supabase Data API.

## Requirements

- Node.js 22 or newer
- A Supabase project with its PostgreSQL database available to the backend

## Setup

1. In your Supabase project, enable the **Data API**. Back up existing data, then run `database/schema.sql`, `database/data-api-functions.sql`, and `database/seed.sql`, in that order. The schema migration renames existing ID/name/quantity columns to the final data-dictionary names without dropping the eight tables or their records, adds missing fields, and reapplies foreign-key actions. The seed script inserts four starter categories only.
2. Install the shared validation dependency from the repository root:

   ```powershell
   npm --prefix shared install
   ```

3. In `backend/`, install dependencies and create your local environment file:

   ```powershell
   cd backend
   npm install
   Copy-Item .env.example .env
   ```

4. In `backend/.env`, set `SUPABASE_URL` to your project URL and `SUPABASE_SERVICE_ROLE_KEY` to the server-only secret/service-role key from **Project Settings → API Keys**. Keep this key private; never put it in frontend code or share it. The backend uses the Data API for all table access. Set a random `JWT_SECRET` of at least 32 characters and a unique initial admin password of at least 12 characters. PowerShell can generate a JWT secret with:

   ```powershell
   $bytes = New-Object byte[] 48
   [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   [Convert]::ToBase64String($bytes)
   ```

   Keep `SUPABASE_SERVICE_ROLE_KEY` and `JWT_SECRET` private, and do not commit `.env`. The schema enables row-level security and grants table access only to the backend's service role; the Data API functions are also restricted to that role.
5. Create the first administrator:

   ```powershell
   npm run seed:users
   ```

6. For the assignment's sample-row requirement, run `database/for demo/assignment-sample-data.sql` in Supabase SQL Editor after creating an Admin account. Together with the four starter categories, it brings each of the seven non-account core tables to at least 10 rows, even on a clean database. It uses an existing active Admin/Staff for required foreign keys and does not create user accounts; the `user` table is intentionally excluded. Use this only in the database you intend to submit or demonstrate.

7. Install the frontend dependencies and build the React app:

   ```powershell
   npm --prefix ../frontend install
   npm --prefix ../frontend run build
   ```

8. Start the server and open the application:

   ```powershell
   npm start
   ```

   Open `http://localhost:3000`. The Express server serves the frontend and API from one origin. For access from other computers, set `HOST=0.0.0.0` in `.env`, allow the chosen port through the host firewall, and open the server's LAN address from those computers.

To check the backend JavaScript after setup, run `npm run check` from `backend/`. Run `npm test` there to verify role authorization, and `npm --prefix shared test` from the repository root to verify shared validation. To rebuild the frontend later, run `npm run build:frontend` from `backend/`.

The Admin **Activity log** records authenticated API route, user, method, and response status without request bodies or credentials. For an existing Supabase project, run `database/add-activity-log.sql` in the SQL Editor before deploying the updated app. To measure the PDF's 3-second target against a running deployment, set `API_BASE_URL` and `API_TOKEN` in the local shell and run `npm run check:performance` from `backend/`; it checks five requests per endpoint and fails if any exceeds 3 seconds.

Availability and recoverability require hosting configuration: configure a recurring Supabase backup/PITR option supported by your plan, store exports separately from the project, and rehearse a restore before relying on it. Configure an uptime monitor to poll `/api/health` and alert on failures. These are deployment controls, not settings this repository can activate.

For frontend development with Vite, start the backend with `npm start` in `backend/`, then run `npm install` and `npm run dev` in `frontend/`. The Vite server proxies `/api` requests to the backend.

The initial admin credentials are the values in `.env`; keep `.env` private and change the initial password after the first sign-in. Do not deploy with the example secret.

## Database model

The core normalized model uses these eight tables and data-dictionary fields: `category` (`category_id`, `category_name`, `description`), `product` (`product_id`, `product_name`, `size_spec`, `material`, `thread_type`, `grade_type`, `unit_price`, `stock_qty`, `reorder_level`, `category_id`, `supplier_id`), `supplier` (`supplier_id`, `supplier_name`, `contact_person`, `phone`, `email`, `address`), `customer` (`customer_id`, `customer_name`, `phone`, `address`), `user` (`user_id`, `full_name`, `username`, `password_hash`, `role`), `sales_order` (`order_id`, `order_date`, `total_amount`, `payment_method`, `customer_id`, `user_id`), `order_item` (`item_id`, `order_id`, `product_id`, `quantity`, `unit_price`, `subtotal`), and `stock_in` (`stock_in_id`, `product_id`, `supplier_id`, `user_id`, `quantity_added`, `date_received`, `cost_per_unit`). App-required fields such as SKU, customer email, account status, notes, and timestamps are retained as additional columns. Price changes are retained in `product_price_history`; staff attendance extends the model with `staff_attendance_pin` and `staff_attendance`; authenticated API access is recorded in `activity_log`.

The schema enforces the requested relationship rules: category updates cascade and category deletion is restricted while products exist; supplier/customer deletion sets their optional references to `NULL`; order and stock-in user references and product history references are restricted; and deleting an order cascades to its order items.

The inventory, customer catalog, sales product picker, stock-in product picker, order history, and activity log use server-side pagination; product pickers also use 300 ms debounced search. Product search is backed by a trigram index. Shared Zod schemas validate matching authentication, product, order, and stock-in forms and backend routes; the API accepts order quantities but never trusts client prices. Password hashes use bcrypt and the `password_hash` column is `varchar(255)`.

## Included workflows

- Admin accounts have full access, including user and category administration.
- Staff accounts can handle daily operations and reports, but cannot administer users/categories or delete records.
- Customers can sign up immediately, browse available products, place orders, view only their own order history, and update their contact profile.
- Role-protected sign-in, customer registration, and administrator account management
- Product, category, supplier, and customer records
- Product specifications (size, material, thread, and grade), supplier contact person, customer address, and sales payment method
- Sales with server-side prices, stock validation, and transactional stock deduction
- Transactional stock-in, order history, cancellation with stock restoration
- Staff PIN clock-in/out, private staff history, and admin-wide attendance records; PINs are stored as hashes
- Admin-only activity log for authenticated API access, response statuses, and account attribution
- Dashboard, date-filtered sales, best-seller, order, and low-stock reports, CSV exports, and print-ready reports and sales receipts

All protected API routes require a bearer token, and role permissions are enforced by the backend as well as the frontend. Public registration always creates a Customer account; customers cannot select an employee or administrator role. Customer orders are created as pending and are associated with the signed-in customer, and customers can only retrieve their own orders. Business calculations and inventory changes happen in the backend; the frontend never connects directly to Supabase. The service role key is used only by the backend and bypasses RLS, so it must remain server-side.

Attendance permissions are role-specific: staff set their own six-digit PIN and can clock in/out and view only their own records; admins can review all staff records; customers cannot access attendance. PINs are stored as bcrypt hashes and are never returned by the API.

The database defines business functions including `fn_stock_status`, `fn_order_total`, `fn_daily_sales`, and `fn_sales_report`; stored procedures including `sp_create_order`, `sp_update_order_status`, `sp_cancel_order`, and `sp_record_stock_in`; and triggers for price history, order-item validation/pricing, stock adjustment, and order totals. Supabase Data API exposes functions rather than procedures, so the order and stock-in routes call `api_*_via_procedure` RPC functions, which invoke the matching stored procedure with PostgreSQL `CALL`. The procedures delegate to the existing validated business routines. These database calls are atomic; order creation, status changes, cancellation, and stock-in either complete together or fail without partial changes.

Keep assignment deliverables and any completed report or presentation in your own backed-up storage; they are not part of this application repository.

## Frontend files

- `frontend/src/main.jsx` mounts the React application.
- `frontend/src/App.jsx` contains sign-in, navigation, shared dialogs, and API access.
- `frontend/src/pages.jsx` contains the dashboard, inventory, sales, orders, stock-in, contacts, reports, and user-management pages.
- `frontend/vite.config.js` configures the development server and API proxy.
- `frontend/css/` separates base styles, layout, components, and responsive rules.
