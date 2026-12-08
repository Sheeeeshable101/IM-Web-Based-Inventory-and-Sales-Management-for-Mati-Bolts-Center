CREATE OR REPLACE FUNCTION public.fn_daily_sales(p_sale_date date)
RETURNS TABLE(order_count bigint, sales_total numeric)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    COUNT(*)::bigint,
    COALESCE(SUM(total_amount), 0)::numeric
  FROM public.sales_order
  WHERE status = 'Completed'
    AND order_date >= p_sale_date::timestamp
    AND order_date < (p_sale_date + 1)::timestamp;
$$;

CREATE OR REPLACE FUNCTION public.fn_stock_status(p_product_id bigint)
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN NOT p.active THEN 'Inactive'
    WHEN p.stock_qty <= 0 THEN 'Out of stock'
    WHEN p.stock_qty <= COALESCE(p.reorder_level, 0) THEN 'Low stock'
    ELSE 'In stock'
  END
  FROM public.product AS p
  WHERE p.product_id = p_product_id;
$$;

CREATE OR REPLACE FUNCTION public.record_stock_movement(
  p_product_id bigint,
  p_product_sku text,
  p_product_name text,
  p_movement_type text,
  p_quantity_delta integer,
  p_previous_stock integer,
  p_new_stock integer,
  p_actor_user_id bigint,
  p_reference_type text,
  p_reference_id bigint,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_username text;
BEGIN
  IF p_actor_user_id IS NOT NULL THEN
    SELECT username INTO v_actor_username
    FROM public."user"
    WHERE user_id = p_actor_user_id;
  END IF;

  INSERT INTO public.stock_movement (
    product_id,
    product_sku,
    product_name,
    movement_type,
    quantity_delta,
    previous_stock,
    new_stock,
    actor_user_id,
    actor_username,
    reference_type,
    reference_id,
    reason
  )
  VALUES (
    p_product_id,
    COALESCE(p_product_sku, ''),
    COALESCE(p_product_name, ''),
    p_movement_type,
    p_quantity_delta,
    p_previous_stock,
    p_new_stock,
    p_actor_user_id,
    v_actor_username,
    p_reference_type,
    p_reference_id,
    NULLIF(BTRIM(p_reason), '')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.api_dashboard()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'today', (
      SELECT jsonb_build_object(
        'order_count', sales.order_count,
        'sales_total', sales.sales_total
      )
      FROM public.fn_daily_sales(CURRENT_DATE) AS sales
    ),
    'inventory', jsonb_build_object(
      'product_count', (SELECT COUNT(*) FROM public.product WHERE active),
      'units_in_stock', (SELECT COALESCE(SUM(stock_qty), 0) FROM public.product WHERE active)
    ),
    'low_stock_count', (SELECT COUNT(*) FROM public.v_low_stock),
    'recent_orders', COALESCE((
      SELECT jsonb_agg(to_jsonb(recent_order))
      FROM (
        SELECT o.order_id AS id, o.total_amount, o.status, o.order_date AS created_at, c.customer_name
        FROM public.sales_order AS o
        LEFT JOIN public.customer AS c ON c.customer_id = o.customer_id
        ORDER BY o.order_date DESC
        LIMIT 8
      ) AS recent_order
    ), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.api_low_stock()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    jsonb_agg(to_jsonb(low_stock) ORDER BY low_stock.stock_quantity, low_stock.name),
    '[]'::jsonb
  )
  FROM public.v_low_stock AS low_stock;
$$;

DROP FUNCTION IF EXISTS public.api_search_products(text, bigint, boolean, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.api_search_products(text, bigint, boolean, boolean, integer, integer, boolean);
CREATE OR REPLACE FUNCTION public.api_search_products(
  p_query text,
  p_category_id bigint,
  p_low_stock_only boolean,
  p_available_only boolean,
  p_page integer,
  p_page_size integer,
  p_include_inactive boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  search_term text := NULLIF(BTRIM(p_query), '');
  result_total bigint;
  result_items jsonb;
BEGIN
  IF p_page IS NULL OR p_page < 1 OR p_page > 100000
    OR p_page_size IS NULL OR p_page_size < 1 OR p_page_size > 100
    OR (p_query IS NOT NULL AND length(p_query) > 100) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid product page request.';
  END IF;

  SELECT COUNT(*)
  INTO result_total
  FROM public.product AS p
  LEFT JOIN public.category AS c ON c.category_id = p.category_id
  WHERE (p_category_id IS NULL OR p.category_id = p_category_id)
    AND (COALESCE(p_include_inactive, false) OR p.active)
    AND (NOT COALESCE(p_low_stock_only, false) OR (p.active AND p.stock_qty <= COALESCE(p.reorder_level, 0)))
    AND (NOT COALESCE(p_available_only, false) OR (p.active AND p.stock_qty > 0))
    AND (
      search_term IS NULL
      OR lower(
        COALESCE(p.sku, '') || ' ' || COALESCE(p.product_name, '') || ' ' ||
        COALESCE(p.material, '') || ' ' || COALESCE(p.size_spec, '') || ' ' ||
        COALESCE(p.thread_type, '') || ' ' || COALESCE(p.grade_type, '')
      )
        LIKE '%' || lower(search_term) || '%'
      OR COALESCE(p.description, '') ILIKE '%' || search_term || '%'
      OR c.category_name ILIKE '%' || search_term || '%'
    );

  SELECT COALESCE(jsonb_agg(to_jsonb(page_rows) ORDER BY page_rows.name, page_rows.id), '[]'::jsonb)
  INTO result_items
  FROM (
    SELECT
      p.product_id AS id,
      p.sku,
      p.product_name AS name,
      p.description,
      p.category_id,
      p.supplier_id,
      p.size_spec AS size,
      p.material,
      p.thread_type,
      p.grade_type,
      p.purchase_price,
      p.unit_price AS price,
      p.stock_qty AS stock_quantity,
      COALESCE(p.reorder_level, 0) AS reorder_level,
      p.active,
      public.fn_stock_status(p.product_id) AS stock_status,
      p.created_at,
      c.category_name,
      s.supplier_name
    FROM public.product AS p
    LEFT JOIN public.category AS c ON c.category_id = p.category_id
    LEFT JOIN public.supplier AS s ON s.supplier_id = p.supplier_id
    WHERE (p_category_id IS NULL OR p.category_id = p_category_id)
      AND (COALESCE(p_include_inactive, false) OR p.active)
      AND (NOT COALESCE(p_low_stock_only, false) OR (p.active AND p.stock_qty <= COALESCE(p.reorder_level, 0)))
      AND (NOT COALESCE(p_available_only, false) OR (p.active AND p.stock_qty > 0))
      AND (
        search_term IS NULL
        OR lower(
          COALESCE(p.sku, '') || ' ' || COALESCE(p.product_name, '') || ' ' ||
          COALESCE(p.material, '') || ' ' || COALESCE(p.size_spec, '') || ' ' ||
          COALESCE(p.thread_type, '') || ' ' || COALESCE(p.grade_type, '')
        )
          LIKE '%' || lower(search_term) || '%'
        OR COALESCE(p.description, '') ILIKE '%' || search_term || '%'
        OR c.category_name ILIKE '%' || search_term || '%'
      )
    ORDER BY p.product_name, p.product_id
    LIMIT p_page_size
    OFFSET (p_page - 1) * p_page_size
  ) AS page_rows;

  RETURN jsonb_build_object(
    'items', result_items,
    'total', result_total,
    'page', p_page,
    'page_size', p_page_size
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.api_category_product_counts()
RETURNS TABLE(category_id bigint, product_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT c.category_id, COUNT(p.product_id)
  FROM public.category AS c
  LEFT JOIN public.product AS p ON p.category_id = c.category_id
  GROUP BY c.category_id
  ORDER BY c.category_id;
$$;

CREATE OR REPLACE FUNCTION public.fn_sales_report(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH filtered_orders AS (
    SELECT
      o.order_id,
      o.order_date,
      o.subtotal_amount,
      o.discount_amount,
      o.tax_amount,
      o.total_amount
    FROM public.sales_order AS o
    WHERE o.status = 'Completed'
      AND (p_from IS NULL OR o.order_date >= p_from::timestamp)
      AND (p_to IS NULL OR o.order_date < (p_to + 1)::timestamp)
  ),
  summary AS (
    SELECT
      COUNT(*)::bigint AS order_count,
      COALESCE(SUM(subtotal_amount), 0)::numeric(12, 2) AS subtotal_total,
      COALESCE(SUM(discount_amount), 0)::numeric(12, 2) AS discount_total,
      COALESCE(SUM(tax_amount), 0)::numeric(12, 2) AS tax_total,
      COALESCE(SUM(total_amount), 0)::numeric(12, 2) AS sales_total
    FROM filtered_orders
  ),
  daily AS (
    SELECT
      fo.order_date::date AS sale_date,
      COUNT(*) AS order_count,
      SUM(fo.subtotal_amount) AS subtotal_total,
      SUM(fo.discount_amount) AS discount_total,
      SUM(fo.tax_amount) AS tax_total,
      SUM(fo.total_amount) AS sales_total
    FROM filtered_orders AS fo
    GROUP BY fo.order_date::date
  ),
  weekly AS (
    SELECT
      date_trunc('week', fo.order_date)::date AS week_start,
      COUNT(*) AS order_count,
      SUM(fo.subtotal_amount) AS subtotal_total,
      SUM(fo.discount_amount) AS discount_total,
      SUM(fo.tax_amount) AS tax_total,
      SUM(fo.total_amount) AS sales_total
    FROM filtered_orders AS fo
    GROUP BY date_trunc('week', fo.order_date)::date
  ),
  monthly AS (
    SELECT
      to_char(fo.order_date, 'YYYY-MM') AS sale_month,
      COUNT(*) AS order_count,
      SUM(fo.subtotal_amount) AS subtotal_total,
      SUM(fo.discount_amount) AS discount_total,
      SUM(fo.tax_amount) AS tax_total,
      SUM(fo.total_amount) AS sales_total
    FROM filtered_orders AS fo
    GROUP BY to_char(fo.order_date, 'YYYY-MM')
  ),
  top_sellers AS (
    SELECT
      p.product_id AS id,
      p.sku,
      p.product_name AS name,
      SUM(oi.quantity) AS quantity_sold,
      SUM(oi.subtotal) AS sales_total
    FROM public.order_item AS oi
    JOIN filtered_orders AS fo ON fo.order_id = oi.order_id
    JOIN public.product AS p ON p.product_id = oi.product_id
    GROUP BY p.product_id, p.sku, p.product_name
    ORDER BY quantity_sold DESC
    LIMIT 10
  )
  SELECT jsonb_build_object(
    'summary', (SELECT to_jsonb(summary) FROM summary),
    'daily', COALESCE((
      SELECT jsonb_agg(to_jsonb(day) ORDER BY day.sale_date DESC) FROM daily AS day
    ), '[]'::jsonb),
    'weekly', COALESCE((
      SELECT jsonb_agg(to_jsonb(wk) ORDER BY wk.week_start DESC) FROM weekly AS wk
    ), '[]'::jsonb),
    'monthly', COALESCE((
      SELECT jsonb_agg(to_jsonb(mo) ORDER BY mo.sale_month DESC) FROM monthly AS mo
    ), '[]'::jsonb),
    'top_sellers', COALESCE((
      SELECT jsonb_agg(to_jsonb(seller) ORDER BY seller.quantity_sold DESC) FROM top_sellers AS seller
    ), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.api_sales_report(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT public.fn_sales_report(p_from, p_to);
$$;

CREATE OR REPLACE FUNCTION public.fn_procurement_report(
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_supplier_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH filtered_deliveries AS (
    SELECT
      si.stock_in_id AS id,
      si.product_id,
      p.sku,
      p.product_name,
      si.supplier_id,
      COALESCE(s.supplier_name, 'Unassigned supplier') AS supplier_name,
      si.user_id,
      u.full_name AS staff_name,
      si.quantity_added AS quantity,
      si.cost_per_unit,
      round(si.quantity_added * si.cost_per_unit, 2) AS total_cost,
      si.date_received AS received_at,
      si.notes
    FROM public.stock_in AS si
    JOIN public.product AS p ON p.product_id = si.product_id
    LEFT JOIN public.supplier AS s ON s.supplier_id = si.supplier_id
    JOIN public."user" AS u ON u.user_id = si.user_id
    WHERE (p_from IS NULL OR si.date_received >= p_from::timestamp)
      AND (p_to IS NULL OR si.date_received < (p_to + 1)::timestamp)
      AND (p_supplier_id IS NULL OR si.supplier_id = p_supplier_id)
  ),
  summary AS (
    SELECT
      COUNT(*)::bigint AS delivery_count,
      COALESCE(SUM(quantity), 0)::bigint AS total_units,
      COALESCE(SUM(total_cost), 0)::numeric(12, 2) AS total_cost
    FROM filtered_deliveries
  ),
  by_supplier AS (
    SELECT
      supplier_id,
      supplier_name,
      COUNT(*)::bigint AS delivery_count,
      COALESCE(SUM(quantity), 0)::bigint AS total_units,
      COALESCE(SUM(total_cost), 0)::numeric(12, 2) AS total_cost,
      MAX(received_at) AS last_received_at
    FROM filtered_deliveries
    GROUP BY supplier_id, supplier_name
  ),
  recent_deliveries AS (
    SELECT *
    FROM filtered_deliveries
    ORDER BY received_at DESC, id DESC
    LIMIT 500
  )
  SELECT jsonb_build_object(
    'summary', (SELECT to_jsonb(summary) FROM summary),
    'by_supplier', COALESCE((
      SELECT jsonb_agg(to_jsonb(sup) ORDER BY sup.total_cost DESC, sup.supplier_name) FROM by_supplier AS sup
    ), '[]'::jsonb),
    'deliveries', COALESCE((
      SELECT jsonb_agg(to_jsonb(del) ORDER BY del.received_at DESC, del.id DESC) FROM recent_deliveries AS del
    ), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.api_procurement_report(
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_supplier_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT public.fn_procurement_report(p_from, p_to, p_supplier_id);
$$;

DROP FUNCTION IF EXISTS public.api_create_order_via_procedure(bigint, bigint, text, text, jsonb);
DROP FUNCTION IF EXISTS public.api_create_order_via_procedure(bigint, bigint, text, text, jsonb, numeric, numeric);
DROP PROCEDURE IF EXISTS public.sp_create_order(bigint, bigint, text, text, jsonb);
DROP PROCEDURE IF EXISTS public.sp_create_order(bigint, bigint, text, text, jsonb, jsonb);
DROP PROCEDURE IF EXISTS public.sp_create_order(bigint, bigint, text, text, jsonb, numeric, numeric, jsonb);
DROP PROCEDURE IF EXISTS public.txn_process_sale(bigint, bigint, text, text, jsonb, numeric, numeric, jsonb);
DROP FUNCTION IF EXISTS public.api_create_order(bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS public.api_create_order(bigint, bigint, text, text, jsonb);
DROP FUNCTION IF EXISTS public.api_create_order(bigint, bigint, text, text, jsonb, numeric, numeric);

CREATE OR REPLACE FUNCTION public.api_create_order(
  p_customer_id bigint,
  p_user_id bigint,
  p_status text,
  p_payment_method text,
  p_items jsonb,
  p_discount_amount numeric DEFAULT 0,
  p_tax_rate numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  item record;
  product_row public.product%ROWTYPE;
  priced_item record;
  created_order_id bigint;
  subtotal numeric(12, 2) := 0;
  discount numeric(12, 2) := round(COALESCE(p_discount_amount, 0), 2);
  tax_pct numeric(5, 2) := round(COALESCE(p_tax_rate, 0), 2);
  taxable_amount numeric(12, 2);
  tax_total numeric(12, 2);
  total numeric(12, 2);
  line_total numeric(12, 2);
  priced_items jsonb := '[]'::jsonb;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'An order must contain at least one item.';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'An order must contain at least one item.';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('Pending', 'Completed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'New orders may be Pending or Completed.';
  END IF;
  IF p_payment_method IS NOT NULL AND length(p_payment_method) > 30 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'payment_method must be at most 30 characters.';
  END IF;
  IF discount < 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Discount amount cannot be negative.';
  END IF;
  IF tax_pct < 0 OR tax_pct > 100 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Tax rate must be between 0 and 100.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS entry(value)
    GROUP BY (entry.value->>'product_id')::bigint
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Each product may only appear once in an order.';
  END IF;
  IF p_customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customer WHERE customer_id = p_customer_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Selected customer does not exist.';
  END IF;

  FOR item IN
    SELECT
      (entry.value->>'product_id')::bigint AS product_id,
      (entry.value->>'quantity')::integer AS quantity
    FROM jsonb_array_elements(p_items) AS entry(value)
    ORDER BY (entry.value->>'product_id')::bigint
  LOOP
    IF item.product_id IS NULL OR item.quantity IS NULL OR item.product_id <= 0 OR item.quantity <= 0 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Product IDs and quantities must be positive.';
    END IF;
    SELECT * INTO product_row
    FROM public.product
    WHERE product_id = item.product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = format('Product %s was not found.', item.product_id);
    END IF;
    IF NOT product_row.active THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('%s is inactive and cannot be ordered.', product_row.product_name);
    END IF;
    IF product_row.stock_qty < item.quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = format('Not enough stock for %s. Available: %s.', product_row.product_name, product_row.stock_qty);
    END IF;
    line_total := round(product_row.unit_price * item.quantity, 2);
    subtotal := round(subtotal + line_total, 2);
    priced_items := priced_items || jsonb_build_array(jsonb_build_object(
      'product_id', item.product_id,
      'quantity', item.quantity,
      'price', product_row.unit_price,
      'line_total', line_total
    ));
  END LOOP;

  IF discount > subtotal THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Discount amount cannot exceed the order subtotal.';
  END IF;
  taxable_amount := round(subtotal - discount, 2);
  tax_total := round(taxable_amount * (tax_pct / 100.0), 2);
  total := round(taxable_amount + tax_total, 2);

  INSERT INTO public.sales_order AS created_order (
    customer_id,
    user_id,
    subtotal_amount,
    discount_amount,
    tax_rate,
    tax_amount,
    total_amount,
    status,
    payment_method
  )
  VALUES (
    p_customer_id,
    p_user_id,
    subtotal,
    discount,
    tax_pct,
    tax_total,
    total,
    p_status,
    NULLIF(BTRIM(p_payment_method), '')
  )
  RETURNING created_order.order_id INTO created_order_id;

  FOR priced_item IN
    SELECT *
    FROM jsonb_to_recordset(priced_items) AS row_data(
      product_id bigint,
      quantity integer,
      price numeric,
      line_total numeric
    )
  LOOP
    INSERT INTO public.order_item (order_id, product_id, quantity, unit_price, subtotal)
    VALUES (created_order_id, priced_item.product_id, priced_item.quantity, priced_item.price, priced_item.line_total);
  END LOOP;

  RETURN jsonb_build_object(
    'id', created_order_id,
    'subtotal_amount', subtotal,
    'discount_amount', discount,
    'tax_rate', tax_pct,
    'tax_amount', tax_total,
    'total_amount', total,
    'status', p_status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.api_update_order_status(p_order_id bigint, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  order_row public.sales_order%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('Pending', 'Completed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'status must be Pending or Completed; use api_cancel_order to cancel.';
  END IF;
  SELECT * INTO order_row
  FROM public.sales_order
  WHERE order_id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Order not found.';
  END IF;
  IF order_row.status = 'Cancelled' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'A cancelled order cannot be reopened.';
  END IF;
  IF order_row.status = 'Completed' AND p_status = 'Pending' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'A completed order cannot be changed back to pending.';
  END IF;

  UPDATE public.sales_order SET status = p_status WHERE order_id = order_row.order_id;
  RETURN jsonb_build_object('message', 'Order status updated.', 'status', p_status);
END;
$$;

DROP FUNCTION IF EXISTS public.api_cancel_order_via_procedure(bigint);
DROP FUNCTION IF EXISTS public.api_cancel_order_via_procedure(bigint, bigint);
DROP PROCEDURE IF EXISTS public.sp_cancel_order(bigint);
DROP PROCEDURE IF EXISTS public.sp_cancel_order(bigint, jsonb);
DROP PROCEDURE IF EXISTS public.sp_cancel_order(bigint, bigint, jsonb);
DROP PROCEDURE IF EXISTS public.txn_cancel_sale(bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS public.api_cancel_order(bigint);
DROP FUNCTION IF EXISTS public.api_cancel_order(bigint, bigint);

CREATE OR REPLACE FUNCTION public.api_cancel_order(
  p_order_id bigint,
  p_actor_user_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  order_row public.sales_order%ROWTYPE;
BEGIN
  SELECT * INTO order_row
  FROM public.sales_order
  WHERE order_id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Order not found.';
  END IF;
  IF order_row.status = 'Cancelled' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Order is already cancelled.';
  END IF;

  IF p_actor_user_id IS NOT NULL THEN
    PERFORM set_config('app.actor_user_id', p_actor_user_id::text, true);
  END IF;

  UPDATE public.sales_order
  SET status = 'Cancelled'
  WHERE order_id = order_row.order_id;

  RETURN jsonb_build_object('message', 'Order cancelled and stock restored.', 'status', 'Cancelled');
END;
$$;

DROP FUNCTION IF EXISTS public.api_record_stock_in_via_procedure(bigint, bigint, bigint, integer, numeric, text);
DROP FUNCTION IF EXISTS public.api_record_stock_in_via_procedure(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone);
DROP PROCEDURE IF EXISTS public.sp_record_stock_in(bigint, bigint, bigint, integer, numeric, text);
DROP PROCEDURE IF EXISTS public.sp_record_stock_in(bigint, bigint, bigint, integer, numeric, text, jsonb);
DROP PROCEDURE IF EXISTS public.sp_record_stock_in(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone, jsonb);
DROP PROCEDURE IF EXISTS public.txn_receive_stock(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone, jsonb);
DROP FUNCTION IF EXISTS public.api_record_stock_in(bigint, bigint, bigint, integer, numeric, text);
DROP FUNCTION IF EXISTS public.api_record_stock_in(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone);

CREATE OR REPLACE FUNCTION public.api_record_stock_in(
  p_product_id bigint,
  p_supplier_id bigint,
  p_user_id bigint,
  p_quantity integer,
  p_cost_per_unit numeric,
  p_notes text,
  p_date_received timestamp without time zone DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  stock_in_id bigint;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_cost_per_unit IS NULL OR p_cost_per_unit < 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Quantity must be positive and cost must not be negative.';
  END IF;
  PERFORM 1 FROM public.product WHERE product_id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Product not found.';
  END IF;

  INSERT INTO public.stock_in AS stock_row (
    product_id,
    supplier_id,
    user_id,
    quantity_added,
    cost_per_unit,
    notes,
    date_received
  )
  VALUES (
    p_product_id,
    p_supplier_id,
    p_user_id,
    p_quantity,
    p_cost_per_unit,
    p_notes,
    COALESCE(p_date_received, CURRENT_TIMESTAMP)
  )
  RETURNING stock_row.stock_in_id INTO stock_in_id;

  RETURN jsonb_build_object('id', stock_in_id);
END;
$$;

DROP FUNCTION IF EXISTS public.api_adjust_stock_via_procedure(bigint, bigint, integer, text);
DROP PROCEDURE IF EXISTS public.sp_adjust_stock(bigint, bigint, integer, text, jsonb);
DROP FUNCTION IF EXISTS public.api_adjust_stock(bigint, bigint, integer, text);

CREATE OR REPLACE FUNCTION public.api_adjust_stock(
  p_product_id bigint,
  p_user_id bigint,
  p_quantity_delta integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  product_row public.product%ROWTYPE;
  cleaned_reason text := NULLIF(BTRIM(p_reason), '');
  updated_stock integer;
BEGIN
  IF p_quantity_delta IS NULL OR p_quantity_delta = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Quantity adjustment must be a non-zero whole number.';
  END IF;
  IF cleaned_reason IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A reason is required for stock adjustments.';
  END IF;

  SELECT * INTO product_row
  FROM public.product
  WHERE product_id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Product not found.';
  END IF;

  updated_stock := product_row.stock_qty + p_quantity_delta;
  IF updated_stock < 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = format('Adjustment exceeds current stock for %s. Available: %s.', product_row.product_name, product_row.stock_qty);
  END IF;

  UPDATE public.product
  SET stock_qty = updated_stock
  WHERE product_id = product_row.product_id;

  PERFORM public.record_stock_movement(
    product_row.product_id,
    product_row.sku,
    product_row.product_name,
    'Adjustment',
    p_quantity_delta,
    product_row.stock_qty,
    updated_stock,
    p_user_id,
    'manual_adjustment',
    NULL,
    cleaned_reason
  );

  RETURN jsonb_build_object(
    'product_id', product_row.product_id,
    'previous_stock', product_row.stock_qty,
    'quantity_delta', p_quantity_delta,
    'new_stock', updated_stock
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.api_register_customer(
  p_name text,
  p_username text,
  p_password_hash text,
  p_phone text,
  p_email text,
  p_address text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  created_customer_id bigint;
  created_user_id bigint;
BEGIN
  INSERT INTO public.customer (customer_name, phone, email, address)
  VALUES (p_name, NULLIF(BTRIM(p_phone), ''), NULLIF(BTRIM(p_email), ''), NULLIF(BTRIM(p_address), ''))
  RETURNING customer_id INTO created_customer_id;

  INSERT INTO public."user" (full_name, username, password_hash, customer_id, role, active)
  VALUES (p_name, p_username, p_password_hash, created_customer_id, 'Customer', true)
  RETURNING user_id INTO created_user_id;

  RETURN jsonb_build_object('id', created_user_id, 'customer_id', created_customer_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.api_register_customer(
  p_name text,
  p_username text,
  p_password_hash text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT public.api_register_customer(p_name, p_username, p_password_hash, p_phone, p_email, NULL);
$$;

CREATE OR REPLACE FUNCTION public.api_update_customer_profile(
  p_user_id bigint,
  p_name text,
  p_phone text,
  p_email text,
  p_address text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  linked_customer_id bigint;
  updated_address text;
BEGIN
  UPDATE public."user" AS account
  SET full_name = p_name
  WHERE account.user_id = p_user_id AND account.role = 'Customer' AND account.active
  RETURNING account.customer_id INTO linked_customer_id;

  IF NOT FOUND OR linked_customer_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Customer profile not found.';
  END IF;

  UPDATE public.customer AS profile
  SET customer_name = p_name,
      phone = NULLIF(BTRIM(p_phone), ''),
      email = NULLIF(BTRIM(p_email), ''),
      address = CASE
        WHEN p_address IS NULL THEN profile.address
        ELSE NULLIF(BTRIM(p_address), '')
      END
  WHERE profile.customer_id = linked_customer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Customer profile not found.';
  END IF;
  SELECT profile.address INTO updated_address
  FROM public.customer AS profile
  WHERE profile.customer_id = linked_customer_id;

  RETURN jsonb_build_object(
    'name', p_name,
    'phone', NULLIF(BTRIM(p_phone), ''),
    'email', NULLIF(BTRIM(p_email), ''),
    'address', updated_address
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.api_update_customer_profile(
  p_user_id bigint,
  p_name text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT public.api_update_customer_profile(p_user_id, p_name, p_phone, p_email, NULL);
$$;

CREATE OR REPLACE FUNCTION public.api_staff_clock_in(p_staff_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_pin_id bigint;
  created_attendance_id bigint;
  clocked_in_at timestamp with time zone;
  attendance_role text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."user"
    WHERE user_id = p_staff_id AND role = 'Staff' AND active
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Active staff account not found.';
  END IF;

  SELECT pin_id INTO current_pin_id
  FROM public.staff_attendance_pin
  WHERE staff_id = p_staff_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Set an attendance PIN before clocking in.';
  END IF;

  INSERT INTO public.staff_attendance (staff_id, pin_id, role)
  VALUES (p_staff_id, current_pin_id, 'Staff')
  ON CONFLICT (staff_id) WHERE time_out IS NULL DO NOTHING
  RETURNING attendance_id, time_in, role
  INTO created_attendance_id, clocked_in_at, attendance_role;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'You are already clocked in.';
  END IF;

  RETURN jsonb_build_object(
    'attendance_id', created_attendance_id,
    'staff_id', p_staff_id,
    'pin_id', current_pin_id,
    'time_in', clocked_in_at,
    'time_out', NULL,
    'role', attendance_role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.api_staff_clock_out(p_staff_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  active_attendance_id bigint;
  current_pin_id bigint;
  clocked_in_at timestamp with time zone;
  clocked_out_at timestamp with time zone;
  attendance_role text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."user"
    WHERE user_id = p_staff_id AND role = 'Staff' AND active
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Active staff account not found.';
  END IF;

  SELECT attendance_id, pin_id, time_in, role
  INTO active_attendance_id, current_pin_id, clocked_in_at, attendance_role
  FROM public.staff_attendance
  WHERE staff_id = p_staff_id AND time_out IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'No active attendance session was found.';
  END IF;

  UPDATE public.staff_attendance
  SET time_out = clock_timestamp()
  WHERE attendance_id = active_attendance_id
  RETURNING time_out INTO clocked_out_at;

  RETURN jsonb_build_object(
    'attendance_id', active_attendance_id,
    'staff_id', p_staff_id,
    'pin_id', current_pin_id,
    'time_in', clocked_in_at,
    'time_out', clocked_out_at,
    'role', attendance_role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.prepare_order_item()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  product_row public.product%ROWTYPE;
  order_status text;
  order_user_id bigint;
  stock_delta integer;
BEGIN
  IF NEW.quantity IS NULL OR NEW.quantity <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Order item quantity must be positive.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT status, user_id INTO order_status, order_user_id
    FROM public.sales_order
    WHERE order_id = NEW.order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Order not found.';
    END IF;
    IF order_status = 'Cancelled' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Items cannot be added to a cancelled order.';
    END IF;

    SELECT * INTO product_row
    FROM public.product
    WHERE product_id = NEW.product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Product not found.';
    END IF;
    IF NOT product_row.active THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Inactive products cannot be added to an order.';
    END IF;
    IF product_row.stock_qty < NEW.quantity THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format(
        'Not enough stock. Available: %s.',
        product_row.stock_qty
      );
    END IF;

    UPDATE public.product
    SET stock_qty = stock_qty - NEW.quantity
    WHERE product_id = NEW.product_id
      AND stock_qty >= NEW.quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Not enough stock to complete the order.';
    END IF;

    PERFORM public.record_stock_movement(
      product_row.product_id,
      product_row.sku,
      product_row.product_name,
      'Sale',
      -NEW.quantity,
      product_row.stock_qty,
      product_row.stock_qty - NEW.quantity,
      order_user_id,
      'sales_order',
      NEW.order_id,
      format('Order #%s item sold', NEW.order_id)
    );
    NEW.unit_price := product_row.unit_price;
  ELSE
    IF NEW.order_id IS DISTINCT FROM OLD.order_id
      OR NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Order item order and product cannot be changed.';
    END IF;

    SELECT status, user_id INTO order_status, order_user_id
    FROM public.sales_order
    WHERE order_id = OLD.order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Order not found.';
    END IF;
    IF order_status = 'Cancelled' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Items in a cancelled order cannot be changed.';
    END IF;

    NEW.unit_price := OLD.unit_price;
    stock_delta := NEW.quantity - OLD.quantity;
    IF stock_delta <> 0 THEN
      SELECT * INTO product_row
      FROM public.product
      WHERE product_id = OLD.product_id
      FOR UPDATE;
      IF stock_delta > 0 THEN
        UPDATE public.product
        SET stock_qty = stock_qty - stock_delta
        WHERE product_id = OLD.product_id
          AND stock_qty >= stock_delta;
        IF NOT FOUND THEN
          RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Not enough stock to increase the order item quantity.';
        END IF;
      ELSE
        UPDATE public.product
        SET stock_qty = stock_qty - stock_delta
        WHERE product_id = OLD.product_id;
      END IF;

      PERFORM public.record_stock_movement(
        product_row.product_id,
        product_row.sku,
        product_row.product_name,
        'Order Adjustment',
        -stock_delta,
        product_row.stock_qty,
        product_row.stock_qty - stock_delta,
        order_user_id,
        'sales_order',
        OLD.order_id,
        format('Order #%s item quantity updated', OLD.order_id)
      );
    END IF;
  END IF;

  NEW.subtotal := round(NEW.quantity * NEW.unit_price, 2);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_order_total(p_order_id bigint)
RETURNS numeric
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(SUM(subtotal), 0)::numeric(12, 2)
  FROM public.order_item
  WHERE order_id = p_order_id;
$$;

CREATE OR REPLACE FUNCTION public.recalculate_sales_order_totals(p_order_id bigint)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_subtotal numeric(12, 2);
  v_discount numeric(12, 2);
  v_tax_rate numeric(5, 2);
  v_effective_discount numeric(12, 2);
  v_taxable numeric(12, 2);
  v_tax numeric(12, 2);
  v_total numeric(12, 2);
BEGIN
  SELECT discount_amount, tax_rate
  INTO v_discount, v_tax_rate
  FROM public.sales_order
  WHERE order_id = p_order_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_subtotal := public.fn_order_total(p_order_id);
  v_effective_discount := LEAST(COALESCE(v_discount, 0), v_subtotal);
  v_taxable := GREATEST(round(v_subtotal - v_effective_discount, 2), 0);
  v_tax := round(v_taxable * (COALESCE(v_tax_rate, 0) / 100.0), 2);
  v_total := round(v_taxable + v_tax, 2);

  UPDATE public.sales_order
  SET subtotal_amount = v_subtotal,
      tax_amount = v_tax,
      total_amount = v_total
  WHERE order_id = p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_sales_order_total()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_sales_order_totals(OLD.order_id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.order_id IS DISTINCT FROM NEW.order_id THEN
    PERFORM public.recalculate_sales_order_totals(OLD.order_id);
  END IF;

  PERFORM public.recalculate_sales_order_totals(NEW.order_id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.return_stock_from_deleted_order_item()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  order_status text;
  order_user_id bigint;
  product_row public.product%ROWTYPE;
BEGIN
  SELECT status, user_id INTO order_status, order_user_id
  FROM public.sales_order
  WHERE order_id = OLD.order_id;
  IF NOT FOUND OR order_status = 'Cancelled' THEN
    RETURN OLD;
  END IF;

  SELECT * INTO product_row
  FROM public.product
  WHERE product_id = OLD.product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN OLD;
  END IF;

  UPDATE public.product
  SET stock_qty = stock_qty + OLD.quantity
  WHERE product_id = OLD.product_id;

  PERFORM public.record_stock_movement(
    product_row.product_id,
    product_row.sku,
    product_row.product_name,
    'Order Reversal',
    OLD.quantity,
    product_row.stock_qty,
    product_row.stock_qty + OLD.quantity,
    order_user_id,
    'sales_order',
    OLD.order_id,
    format('Order #%s item removed — stock restored', OLD.order_id)
  );
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.return_stock_before_order_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  item_total record;
  product_row public.product%ROWTYPE;
BEGIN
  IF OLD.status <> 'Cancelled' THEN
    FOR item_total IN
      SELECT product_id, SUM(quantity)::integer AS quantity
      FROM public.order_item
      WHERE order_id = OLD.order_id
      GROUP BY product_id
      ORDER BY product_id
    LOOP
      SELECT * INTO product_row
      FROM public.product
      WHERE product_id = item_total.product_id
      FOR UPDATE;
      IF FOUND THEN
        UPDATE public.product
        SET stock_qty = stock_qty + item_total.quantity
        WHERE product_id = product_row.product_id;

        PERFORM public.record_stock_movement(
          product_row.product_id,
          product_row.sku,
          product_row.product_name,
          'Order Reversal',
          item_total.quantity,
          product_row.stock_qty,
          product_row.stock_qty + item_total.quantity,
          OLD.user_id,
          'sales_order',
          OLD.order_id,
          format('Order #%s deleted — stock restored', OLD.order_id)
        );
      END IF;
    END LOOP;
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_stock_from_stock_in()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  product_row public.product%ROWTYPE;
BEGIN
  SELECT * INTO product_row
  FROM public.product
  WHERE product_id = NEW.product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Product not found.';
  END IF;

  UPDATE public.product
  SET stock_qty = stock_qty + NEW.quantity_added
  WHERE product_id = NEW.product_id;

  PERFORM public.record_stock_movement(
    product_row.product_id,
    product_row.sku,
    product_row.product_name,
    'Stock-in',
    NEW.quantity_added,
    product_row.stock_qty,
    product_row.stock_qty + NEW.quantity_added,
    NEW.user_id,
    'stock_in',
    NEW.stock_in_id,
    COALESCE(NULLIF(BTRIM(NEW.notes), ''), 'Stock-in delivery recorded')
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.return_stock_on_order_cancel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  item_total record;
  product_row public.product%ROWTYPE;
  v_actor_text text := NULLIF(current_setting('app.actor_user_id', true), '');
  v_actor_id bigint;
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'Cancelled' THEN
    v_actor_id := COALESCE(v_actor_text::bigint, NEW.user_id);
    FOR item_total IN
      SELECT product_id, SUM(quantity)::integer AS quantity
      FROM public.order_item
      WHERE order_id = NEW.order_id
      GROUP BY product_id
      ORDER BY product_id
    LOOP
      SELECT * INTO product_row
      FROM public.product
      WHERE product_id = item_total.product_id
      FOR UPDATE;
      IF FOUND THEN
        UPDATE public.product
        SET stock_qty = stock_qty + item_total.quantity
        WHERE product_id = product_row.product_id;

        PERFORM public.record_stock_movement(
          product_row.product_id,
          product_row.sku,
          product_row.product_name,
          'Order Cancelled',
          item_total.quantity,
          product_row.stock_qty,
          product_row.stock_qty + item_total.quantity,
          v_actor_id,
          'sales_order',
          NEW.order_id,
          format('Order #%s cancelled — stock restored', NEW.order_id)
        );
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_product_price_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.unit_price IS DISTINCT FROM NEW.unit_price THEN
    INSERT INTO public.product_price_history (
      product_id,
      product_sku,
      old_unit_price,
      new_unit_price
    )
    VALUES (
      NEW.product_id,
      NEW.sku,
      OLD.unit_price,
      NEW.unit_price
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_item_calculate_subtotal ON public.order_item;
DROP TRIGGER IF EXISTS order_item_prepare_and_deduct_stock ON public.order_item;
DROP TRIGGER IF EXISTS trg_order_item_deduct_stock ON public.order_item;
DROP FUNCTION IF EXISTS public.calculate_order_item_subtotal();
CREATE TRIGGER trg_order_item_deduct_stock
BEFORE INSERT OR UPDATE ON public.order_item
FOR EACH ROW EXECUTE FUNCTION public.prepare_order_item();

DROP TRIGGER IF EXISTS order_item_refresh_sales_total ON public.order_item;
DROP TRIGGER IF EXISTS trg_order_item_refresh_sales_total ON public.order_item;
CREATE TRIGGER trg_order_item_refresh_sales_total
AFTER INSERT OR UPDATE OR DELETE ON public.order_item
FOR EACH ROW EXECUTE FUNCTION public.refresh_sales_order_total();

DROP TRIGGER IF EXISTS order_item_return_stock_on_delete ON public.order_item;
DROP TRIGGER IF EXISTS trg_order_item_return_stock_on_delete ON public.order_item;
CREATE TRIGGER trg_order_item_return_stock_on_delete
AFTER DELETE ON public.order_item
FOR EACH ROW EXECUTE FUNCTION public.return_stock_from_deleted_order_item();

DROP TRIGGER IF EXISTS stock_in_increment_product_stock ON public.stock_in;
DROP TRIGGER IF EXISTS trg_stock_in_increment_stock ON public.stock_in;
CREATE TRIGGER trg_stock_in_increment_stock
AFTER INSERT ON public.stock_in
FOR EACH ROW EXECUTE FUNCTION public.increment_stock_from_stock_in();

DROP TRIGGER IF EXISTS sales_order_return_stock_on_cancel ON public.sales_order;
DROP TRIGGER IF EXISTS trg_sales_order_restore_on_cancel ON public.sales_order;
CREATE TRIGGER trg_sales_order_restore_on_cancel
AFTER UPDATE OF status ON public.sales_order
FOR EACH ROW EXECUTE FUNCTION public.return_stock_on_order_cancel();

DROP TRIGGER IF EXISTS sales_order_return_stock_on_delete ON public.sales_order;
DROP TRIGGER IF EXISTS trg_sales_order_restore_on_delete ON public.sales_order;
CREATE TRIGGER trg_sales_order_restore_on_delete
BEFORE DELETE ON public.sales_order
FOR EACH ROW EXECUTE FUNCTION public.return_stock_before_order_delete();

DROP TRIGGER IF EXISTS product_record_stock_movement ON public.product;
DROP TRIGGER IF EXISTS product_log_price_change ON public.product;
DROP TRIGGER IF EXISTS trg_product_log_price_change ON public.product;
CREATE TRIGGER trg_product_log_price_change
AFTER UPDATE OF unit_price ON public.product
FOR EACH ROW EXECUTE FUNCTION public.log_product_price_change();

-- ============================================================
-- 3 REQUIRED TRANSACTIONS (txn_*): multi-statement atomic units
-- ============================================================

CREATE PROCEDURE public.txn_process_sale(
  p_customer_id bigint,
  p_user_id bigint,
  p_status text,
  p_payment_method text,
  p_items jsonb,
  p_discount_amount numeric,
  p_tax_rate numeric,
  INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  p_result := public.api_create_order(
    p_customer_id,
    p_user_id,
    p_status,
    p_payment_method,
    p_items,
    p_discount_amount,
    p_tax_rate
  );
END;
$$;

CREATE PROCEDURE public.txn_receive_stock(
  p_product_id bigint,
  p_supplier_id bigint,
  p_user_id bigint,
  p_quantity integer,
  p_cost_per_unit numeric,
  p_notes text,
  p_date_received timestamp without time zone,
  INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  p_result := public.api_record_stock_in(
    p_product_id,
    p_supplier_id,
    p_user_id,
    p_quantity,
    p_cost_per_unit,
    p_notes,
    p_date_received
  );
END;
$$;

CREATE PROCEDURE public.txn_cancel_sale(
  p_order_id bigint,
  p_actor_user_id bigint,
  INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  p_result := public.api_cancel_order(p_order_id, p_actor_user_id);
END;
$$;

-- ============================================================
-- 3 REQUIRED STORED PROCEDURES (sp_*): distinct from txn_*
-- ============================================================

DROP FUNCTION IF EXISTS public.api_update_order_status_via_procedure(bigint, text);
DROP FUNCTION IF EXISTS public.api_update_order_status_via_procedure(bigint, text, bigint);
DROP PROCEDURE IF EXISTS public.sp_update_order_status(bigint, text);
DROP PROCEDURE IF EXISTS public.sp_update_order_status(bigint, text, jsonb);
DROP PROCEDURE IF EXISTS public.sp_update_order_status(bigint, text, bigint, jsonb);
CREATE PROCEDURE public.sp_update_order_status(
  p_order_id bigint,
  p_status text,
  p_actor_user_id bigint,
  INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_status = 'Cancelled' THEN
    CALL public.txn_cancel_sale(p_order_id, p_actor_user_id, p_result);
  ELSE
    p_result := public.api_update_order_status(p_order_id, p_status);
  END IF;
END;
$$;

CREATE PROCEDURE public.sp_adjust_stock(
  p_product_id bigint,
  p_user_id bigint,
  p_quantity_delta integer,
  p_reason text,
  INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  p_result := public.api_adjust_stock(
    p_product_id,
    p_user_id,
    p_quantity_delta,
    p_reason
  );
END;
$$;

DROP FUNCTION IF EXISTS public.api_register_customer_via_procedure(text, text, text, text, text, text);
DROP PROCEDURE IF EXISTS public.sp_register_customer(text, text, text, text, text, text, jsonb);
CREATE PROCEDURE public.sp_register_customer(
  p_name text,
  p_username text,
  p_password_hash text,
  p_phone text,
  p_email text,
  p_address text,
  INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  p_result := public.api_register_customer(
    p_name,
    p_username,
    p_password_hash,
    p_phone,
    p_email,
    p_address
  );
END;
$$;

-- ============================================================
-- SUPABASE DATA API RPC WRAPPERS
-- ============================================================

CREATE OR REPLACE FUNCTION public.api_create_order_via_procedure(
  p_customer_id bigint,
  p_user_id bigint,
  p_status text,
  p_payment_method text,
  p_items jsonb,
  p_discount_amount numeric DEFAULT 0,
  p_tax_rate numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  result jsonb;
BEGIN
  CALL public.txn_process_sale(
    p_customer_id,
    p_user_id,
    p_status,
    p_payment_method,
    p_items,
    p_discount_amount,
    p_tax_rate,
    result
  );
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.api_update_order_status_via_procedure(
  p_order_id bigint,
  p_status text,
  p_actor_user_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  result jsonb;
BEGIN
  CALL public.sp_update_order_status(p_order_id, p_status, p_actor_user_id, result);
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.api_cancel_order_via_procedure(
  p_order_id bigint,
  p_actor_user_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  result jsonb;
BEGIN
  CALL public.txn_cancel_sale(p_order_id, p_actor_user_id, result);
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.api_record_stock_in_via_procedure(
  p_product_id bigint,
  p_supplier_id bigint,
  p_user_id bigint,
  p_quantity integer,
  p_cost_per_unit numeric,
  p_notes text,
  p_date_received timestamp without time zone DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  result jsonb;
BEGIN
  CALL public.txn_receive_stock(
    p_product_id,
    p_supplier_id,
    p_user_id,
    p_quantity,
    p_cost_per_unit,
    p_notes,
    p_date_received,
    result
  );
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.api_adjust_stock_via_procedure(
  p_product_id bigint,
  p_user_id bigint,
  p_quantity_delta integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  result jsonb;
BEGIN
  CALL public.sp_adjust_stock(
    p_product_id,
    p_user_id,
    p_quantity_delta,
    p_reason,
    result
  );
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.api_register_customer_via_procedure(
  p_name text,
  p_username text,
  p_password_hash text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_address text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  result jsonb;
BEGIN
  CALL public.sp_register_customer(
    p_name,
    p_username,
    p_password_hash,
    p_phone,
    p_email,
    p_address,
    result
  );
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.api_dashboard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_low_stock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_search_products(text, bigint, boolean, boolean, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_category_product_counts() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_sales_report(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_procurement_report(date, date, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_cancel_order(bigint, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_cancel_order_via_procedure(bigint, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_create_order(bigint, bigint, text, text, jsonb, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_create_order_via_procedure(bigint, bigint, text, text, jsonb, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_update_order_status(bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_update_order_status_via_procedure(bigint, text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_record_stock_in(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_record_stock_in_via_procedure(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_adjust_stock(bigint, bigint, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_adjust_stock_via_procedure(bigint, bigint, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_register_customer(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_register_customer(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_register_customer_via_procedure(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_update_customer_profile(bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_update_customer_profile(bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_staff_clock_in(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_staff_clock_out(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_stock_status(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_order_total(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_daily_sales(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_sales_report(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_procurement_report(date, date, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_stock_movement(bigint, text, text, text, integer, integer, integer, bigint, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recalculate_sales_order_totals(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prepare_order_item() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_sales_order_total() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.return_stock_from_deleted_order_item() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.return_stock_before_order_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increment_stock_from_stock_in() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.return_stock_on_order_cancel() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_product_price_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.txn_process_sale(bigint, bigint, text, text, jsonb, numeric, numeric, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.txn_receive_stock(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.txn_cancel_sale(bigint, bigint, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.sp_update_order_status(bigint, text, bigint, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.sp_adjust_stock(bigint, bigint, integer, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.sp_register_customer(text, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.api_dashboard() TO service_role;
GRANT EXECUTE ON FUNCTION public.api_low_stock() TO service_role;
GRANT EXECUTE ON FUNCTION public.api_search_products(text, bigint, boolean, boolean, integer, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_category_product_counts() TO service_role;
GRANT EXECUTE ON FUNCTION public.api_sales_report(date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_procurement_report(date, date, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_cancel_order(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_cancel_order_via_procedure(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_create_order(bigint, bigint, text, text, jsonb, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_create_order_via_procedure(bigint, bigint, text, text, jsonb, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_update_order_status(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_update_order_status_via_procedure(bigint, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_record_stock_in(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_record_stock_in_via_procedure(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_adjust_stock(bigint, bigint, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_adjust_stock_via_procedure(bigint, bigint, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_register_customer(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_register_customer(text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_register_customer_via_procedure(text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_update_customer_profile(bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_update_customer_profile(bigint, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_staff_clock_in(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_staff_clock_out(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_stock_status(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_order_total(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_daily_sales(date) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_sales_report(date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_procurement_report(date, date, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_stock_movement(bigint, text, text, text, integer, integer, integer, bigint, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.recalculate_sales_order_totals(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.prepare_order_item() TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_sales_order_total() TO service_role;
GRANT EXECUTE ON FUNCTION public.return_stock_from_deleted_order_item() TO service_role;
GRANT EXECUTE ON FUNCTION public.return_stock_before_order_delete() TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_stock_from_stock_in() TO service_role;
GRANT EXECUTE ON FUNCTION public.return_stock_on_order_cancel() TO service_role;
GRANT EXECUTE ON FUNCTION public.log_product_price_change() TO service_role;
GRANT EXECUTE ON PROCEDURE public.txn_process_sale(bigint, bigint, text, text, jsonb, numeric, numeric, jsonb) TO service_role;
GRANT EXECUTE ON PROCEDURE public.txn_receive_stock(bigint, bigint, bigint, integer, numeric, text, timestamp without time zone, jsonb) TO service_role;
GRANT EXECUTE ON PROCEDURE public.txn_cancel_sale(bigint, bigint, jsonb) TO service_role;
GRANT EXECUTE ON PROCEDURE public.sp_update_order_status(bigint, text, bigint, jsonb) TO service_role;
GRANT EXECUTE ON PROCEDURE public.sp_adjust_stock(bigint, bigint, integer, text, jsonb) TO service_role;
GRANT EXECUTE ON PROCEDURE public.sp_register_customer(text, text, text, text, text, text, jsonb) TO service_role;
