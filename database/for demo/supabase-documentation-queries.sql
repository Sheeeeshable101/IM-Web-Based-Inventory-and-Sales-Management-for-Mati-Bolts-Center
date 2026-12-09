-- ============================================================================
-- MATI BOLTS CENTER (IM101 — Team09)
-- SUPABASE SQL EDITOR DOCUMENTATION & PROOF PLAYBOOK
-- ============================================================================
-- HOW TO USE THIS FILE:
--   1. Open your Supabase project -> SQL Editor -> New Query.
--   2. Run ONLY ONE numbered block at a time (highlight the block and click Run).
--   3. Take a clean screenshot of the SQL + Results panel for each block
--      and save it into the project's `screeshots/` folder using the filename
--      listed in each block header.
--   4. After saving your screenshots, re-run:
--        node docs/build-documentation.mjs
--      and re-export `docs/IM101_Team09_Documentation.pdf` so every screenshot
--      is embedded automatically into the documentation.
-- ============================================================================


-- ============================================================================
-- STEP 0A (REQUIRED FIX): UPDATE LEGACY stock_movement_movement_type_check
-- Run this once so all 6 trigger/procedure movement types succeed cleanly:
-- ============================================================================
ALTER TABLE public.stock_movement DROP CONSTRAINT IF EXISTS stock_movement_movement_type_check;
ALTER TABLE public.stock_movement
  ADD CONSTRAINT stock_movement_movement_type_check
  CHECK (movement_type IN ('Stock-in', 'Sale', 'Order Cancelled', 'Adjustment', 'Order Adjustment', 'Order Reversal'));
ALTER TABLE public.stock_movement DROP CONSTRAINT IF EXISTS stock_movement_reference_type_check;
ALTER TABLE public.stock_movement
  ADD CONSTRAINT stock_movement_reference_type_check
  CHECK (reference_type IS NULL OR reference_type IN ('sales_order', 'stock_in', 'manual_adjustment'));


-- ============================================================================
-- STEP 0B (PREREQUISITE): SEED >= 10 REALISTIC ROWS PER MAIN TABLE
-- ============================================================================
-- First, run the entire contents of:
--   database/for demo/assignment-sample-data.sql
-- in Supabase SQL Editor so category, supplier, customer, product,
-- sales_order, order_item, and stock_in all have >= 10 rows.
--
-- Optional cleanup of early throwaway test rows (ONLY run if you want to
-- remove the single 'asd' supplier / '.' SKU test row from earlier testing;
-- skip if your live orders reference product_id = 1):
--   -- Check what references product_id = 1 first:
--   SELECT product_id, sku, product_name, stock_qty FROM public.product ORDER BY product_id;


-- ============================================================================
-- BLOCK 1: ROW-COUNT VERIFICATION ACROSS ALL 13 TABLES
-- Save screenshot as: screeshots/supa-01-row-counts.png
-- ============================================================================
SELECT table_name, row_count,
       CASE WHEN table_name IN ('category','supplier','customer','product','sales_order','order_item','stock_in')
            THEN CASE WHEN row_count >= 10 THEN 'MEETS >=10 REQ' ELSE 'NEEDS MORE ROWS' END
            ELSE 'AUDIT / SUPPORT TABLE' END AS status
FROM (
  SELECT 'category' AS table_name, COUNT(*) AS row_count FROM public.category
  UNION ALL SELECT 'supplier', COUNT(*) FROM public.supplier
  UNION ALL SELECT 'customer', COUNT(*) FROM public.customer
  UNION ALL SELECT 'user', COUNT(*) FROM public."user"
  UNION ALL SELECT 'product', COUNT(*) FROM public.product
  UNION ALL SELECT 'product_price_history', COUNT(*) FROM public.product_price_history
  UNION ALL SELECT 'sales_order', COUNT(*) FROM public.sales_order
  UNION ALL SELECT 'order_item', COUNT(*) FROM public.order_item
  UNION ALL SELECT 'stock_in', COUNT(*) FROM public.stock_in
  UNION ALL SELECT 'stock_movement', COUNT(*) FROM public.stock_movement
  UNION ALL SELECT 'staff_attendance_pin', COUNT(*) FROM public.staff_attendance_pin
  UNION ALL SELECT 'staff_attendance', COUNT(*) FROM public.staff_attendance
  UNION ALL SELECT 'activity_log', COUNT(*) FROM public.activity_log
) AS counts
ORDER BY table_name;


-- ============================================================================
-- BLOCK 2: VERIFY ALL 7 ACTIVE TRIGGERS (PostgreSQL equivalent of SHOW TRIGGERS)
-- Save screenshot as: screeshots/supa-02-triggers.png
-- ============================================================================
SELECT
  trigger_name,
  event_object_table AS table_name,
  action_timing,
  string_agg(event_manipulation, ', ' ORDER BY event_manipulation) AS events,
  action_statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
GROUP BY trigger_name, event_object_table, action_timing, action_statement
ORDER BY event_object_table, trigger_name;


-- ============================================================================
-- BLOCK 3: TRANSACTION 1 — txn_process_sale (SUCCESSFUL COMMIT)
-- Run 3A (Before), 3B (CALL), then 3C (After).
-- Save screenshot of 3B + 3C result as: screeshots/supa-03-txn-sale-commit.png
-- ============================================================================

-- 3A. Check stock BEFORE sale:
SELECT product_id, sku, product_name, unit_price, stock_qty
FROM public.product
WHERE sku = 'SAMPLE-BOLT-001';

-- 3B. Execute atomic sale transaction (2 units, PHP 10 discount, 12% VAT):
-- Note: PostgreSQL does not allow scalar subqueries directly inside top-level CALL arguments,
-- so we resolve the IDs cleanly in a DO block and invoke CALL public.txn_process_sale(...).
DO $$
DECLARE
  v_customer_id bigint;
  v_user_id bigint;
  v_product_id bigint;
  v_result jsonb;
BEGIN
  SELECT customer_id INTO v_customer_id FROM public.customer WHERE email = 'sample.customer.01@example.test' LIMIT 1;
  SELECT user_id INTO v_user_id FROM public."user" WHERE active AND role IN ('Admin', 'Staff') ORDER BY user_id LIMIT 1;
  SELECT product_id INTO v_product_id FROM public.product WHERE sku = 'SAMPLE-BOLT-001' LIMIT 1;

  CALL public.txn_process_sale(
    v_customer_id,
    v_user_id,
    'Completed',
    'Cash',
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2)),
    10.00,
    12.00,
    v_result
  );
  RAISE NOTICE 'Committed order result: %', v_result;
END;
$$;

-- 3C. Verify stock deducted + latest sales_order + stock_movement audit row:
SELECT
  p.sku,
  p.stock_qty AS updated_stock_qty,
  o.order_id,
  o.subtotal_amount,
  o.discount_amount,
  o.tax_rate,
  o.tax_amount,
  o.total_amount,
  o.status,
  m.movement_type,
  m.quantity_delta,
  m.previous_stock,
  m.new_stock
FROM public.product p
JOIN public.order_item oi ON oi.product_id = p.product_id
JOIN public.sales_order o ON o.order_id = oi.order_id
LEFT JOIN public.stock_movement m
  ON m.reference_type = 'sales_order' AND m.reference_id = o.order_id AND m.product_id = p.product_id
WHERE p.sku = 'SAMPLE-BOLT-001'
ORDER BY o.order_id DESC
LIMIT 3;


-- ============================================================================
-- BLOCK 4: TRANSACTION 1 — txn_process_sale (FAILED / AUTOMATIC ROLLBACK)
-- Run 4A to capture the expected P0001 Insufficient Stock error, then run 4B
-- to prove no order row was inserted and stock_qty did not change.
-- Save screenshot as: screeshots/supa-04-txn-sale-rollback.png
-- ============================================================================

-- 4A. Attempt to order 99,999 units (EXPECTED TO FAIL & ROLL BACK):
DO $$
DECLARE
  v_customer_id bigint;
  v_user_id bigint;
  v_product_id bigint;
  v_result jsonb;
BEGIN
  SELECT customer_id INTO v_customer_id FROM public.customer WHERE email = 'sample.customer.01@example.test' LIMIT 1;
  SELECT user_id INTO v_user_id FROM public."user" WHERE active AND role IN ('Admin', 'Staff') ORDER BY user_id LIMIT 1;
  SELECT product_id INTO v_product_id FROM public.product WHERE sku = 'SAMPLE-BOLT-001' LIMIT 1;

  CALL public.txn_process_sale(
    v_customer_id,
    v_user_id,
    'Completed',
    'Cash',
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 99999)),
    0.00,
    0.00,
    v_result
  );
END;
$$;

-- 4B. Confirm stock_qty remained unchanged after rollback:
SELECT product_id, sku, product_name, stock_qty,
       (SELECT COUNT(*) FROM public.sales_order) AS total_orders_unchanged
FROM public.product
WHERE sku = 'SAMPLE-BOLT-001';


-- ============================================================================
-- BLOCK 5: TRANSACTION 2 — txn_receive_stock + SAVEPOINT / ROLLBACK TO SAVEPOINT
-- Demonstrates explicit BEGIN, SAVEPOINT, ROLLBACK TO SAVEPOINT, and COMMIT.
-- Save screenshot as: screeshots/supa-05-txn-stockin-savepoint.png
-- ============================================================================
BEGIN;

-- Step 1: Valid confirmed delivery (+5 units) — will be KEPT
INSERT INTO public.stock_in (product_id, supplier_id, user_id, quantity_added, cost_per_unit, notes)
SELECT p.product_id, s.supplier_id, u.user_id, 5, 16.00, 'SAVEPOINT Demo - Confirmed Delivery (+5)'
FROM public.product p
JOIN public.supplier s ON s.email = 'sample.supplier.01@example.test'
JOIN public."user" u ON u.active AND u.role IN ('Admin', 'Staff')
WHERE p.sku = 'SAMPLE-BOLT-001'
ORDER BY u.user_id
LIMIT 1;

SAVEPOINT sp_after_confirmed_delivery;

-- Step 2: Erroneous duplicate/oversized entry (+500 units) — will be UNDONE
INSERT INTO public.stock_in (product_id, supplier_id, user_id, quantity_added, cost_per_unit, notes)
SELECT p.product_id, s.supplier_id, u.user_id, 500, 16.00, 'SAVEPOINT Demo - Erroneous Entry (+500)'
FROM public.product p
JOIN public.supplier s ON s.email = 'sample.supplier.01@example.test'
JOIN public."user" u ON u.active AND u.role IN ('Admin', 'Staff')
WHERE p.sku = 'SAMPLE-BOLT-001'
ORDER BY u.user_id
LIMIT 1;

-- Step 3: Roll back ONLY to the savepoint (undoes +500, preserves +5)
ROLLBACK TO SAVEPOINT sp_after_confirmed_delivery;

COMMIT;

-- Verify ONLY the +5 confirmed delivery persisted (and trigger incremented stock by +5):
SELECT si.stock_in_id, p.sku, si.quantity_added, si.cost_per_unit, si.notes, p.stock_qty
FROM public.stock_in si
JOIN public.product p ON p.product_id = si.product_id
WHERE si.notes LIKE 'SAVEPOINT Demo%'
ORDER BY si.stock_in_id DESC;


-- ============================================================================
-- BLOCK 6: TRANSACTION 3 — sp_update_order_status -> txn_cancel_sale
-- Cancels the latest active order for SAMPLE-BOLT-001 and verifies stock
-- restoration via trg_sales_order_restore_on_cancel.
-- Save screenshot as: screeshots/supa-06-txn-cancel-sale.png
-- ============================================================================
DO $$
DECLARE
  v_order_id bigint;
  v_user_id bigint;
  v_result jsonb;
BEGIN
  SELECT o.order_id INTO v_order_id
  FROM public.sales_order o
  JOIN public.order_item oi ON oi.order_id = o.order_id
  JOIN public.product p ON p.product_id = oi.product_id
  WHERE p.sku = 'SAMPLE-BOLT-001' AND o.status <> 'Cancelled'
  ORDER BY o.order_id DESC LIMIT 1;
  SELECT user_id INTO v_user_id FROM public."user" WHERE active AND role IN ('Admin', 'Staff') ORDER BY user_id LIMIT 1;

  CALL public.sp_update_order_status(v_order_id, 'Cancelled', v_user_id, v_result);
  RAISE NOTICE 'Cancellation result: %', v_result;
END;
$$;

-- Verify Cancelled status + restored stock_movement entry:
SELECT m.movement_id, m.product_sku, m.movement_type, m.quantity_delta,
       m.previous_stock, m.new_stock, m.reference_id AS order_id, m.reason, m.created_at
FROM public.stock_movement m
WHERE m.product_sku = 'SAMPLE-BOLT-001'
ORDER BY m.movement_id DESC
LIMIT 5;


-- ============================================================================
-- BLOCK 7: STORED PROCEDURE & FUNCTION VERIFICATION (sp_adjust_stock + fn_*)
-- Save screenshot as: screeshots/supa-07-sp-and-functions.png
-- ============================================================================

-- 7A. Test sp_adjust_stock (+2 bin recount):
DO $$
DECLARE
  v_product_id bigint;
  v_user_id bigint;
  v_result jsonb;
BEGIN
  SELECT product_id INTO v_product_id FROM public.product WHERE sku = 'SAMPLE-BOLT-001' LIMIT 1;
  SELECT user_id INTO v_user_id FROM public."user" WHERE active AND role IN ('Admin', 'Staff') ORDER BY user_id LIMIT 1;

  CALL public.sp_adjust_stock(v_product_id, v_user_id, 2, 'Cycle count audit adjustment (+2)', v_result);
  RAISE NOTICE 'Adjustment result: %', v_result;
END;
$$;

-- 7B. Test fn_stock_status, fn_daily_sales, fn_order_total, fn_sales_report, fn_procurement_report:
SELECT
  p.sku,
  p.product_name,
  p.stock_qty,
  p.reorder_level,
  public.fn_stock_status(p.product_id) AS stock_status,
  (SELECT order_count FROM public.fn_daily_sales(CURRENT_DATE)) AS today_orders,
  (SELECT sales_total FROM public.fn_daily_sales(CURRENT_DATE)) AS today_sales_php,
  (public.fn_sales_report(NULL, NULL)->'summary'->>'sales_total')::numeric AS all_time_sales_php,
  (public.fn_procurement_report(NULL, NULL, NULL)->'summary'->>'total_cost')::numeric AS all_time_procurement_php
FROM public.product p
ORDER BY p.product_id
LIMIT 10;


-- ============================================================================
-- BLOCK 8: TABLE EDITOR SCREENSHOTS (AFTER RUNNING STEP 0 SEED)
-- Open Supabase -> Table Editor and screenshot these tables with >= 10 rows:
--   - public.product        -> save as: screeshots/supa-table-product.png
--   - public.supplier       -> save as: screeshots/supa-table-supplier.png
--   - public.customer       -> save as: screeshots/supa-table-customer.png
--   - public.sales_order    -> save as: screeshots/supa-table-sales-order.png
--   - public.order_item     -> save as: screeshots/supa-table-order-item.png
--   - public.stock_in       -> save as: screeshots/supa-table-stock-in.png
--   - public.stock_movement -> save as: screeshots/supa-table-stock-movement.png
-- ============================================================================
