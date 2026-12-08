BEGIN;

INSERT INTO public.category (category_name, description) VALUES
  ('Sample - Washers', 'Assignment sample category'),
  ('Sample - Anchors', 'Assignment sample category'),
  ('Sample - Threaded Rods', 'Assignment sample category'),
  ('Sample - Nails', 'Assignment sample category'),
  ('Sample - Drill Bits', 'Assignment sample category'),
  ('Sample - Measuring Tools', 'Assignment sample category')
ON CONFLICT (category_name) DO NOTHING;

WITH sample(supplier_name, contact_person, phone, email, address) AS (
  VALUES
    ('Sample Supplier 01', 'Sample Contact 01', '09992000001', 'sample.supplier.01@example.test', 'Sample Address 01, Mati City'),
    ('Sample Supplier 02', 'Sample Contact 02', '09992000002', 'sample.supplier.02@example.test', 'Sample Address 02, Mati City'),
    ('Sample Supplier 03', 'Sample Contact 03', '09992000003', 'sample.supplier.03@example.test', 'Sample Address 03, Mati City'),
    ('Sample Supplier 04', 'Sample Contact 04', '09992000004', 'sample.supplier.04@example.test', 'Sample Address 04, Mati City'),
    ('Sample Supplier 05', 'Sample Contact 05', '09992000005', 'sample.supplier.05@example.test', 'Sample Address 05, Mati City'),
    ('Sample Supplier 06', 'Sample Contact 06', '09992000006', 'sample.supplier.06@example.test', 'Sample Address 06, Mati City'),
    ('Sample Supplier 07', 'Sample Contact 07', '09992000007', 'sample.supplier.07@example.test', 'Sample Address 07, Mati City'),
    ('Sample Supplier 08', 'Sample Contact 08', '09992000008', 'sample.supplier.08@example.test', 'Sample Address 08, Mati City'),
    ('Sample Supplier 09', 'Sample Contact 09', '09992000009', 'sample.supplier.09@example.test', 'Sample Address 09, Mati City'),
    ('Sample Supplier 10', 'Sample Contact 10', '09992000010', 'sample.supplier.10@example.test', 'Sample Address 10, Mati City')
)
INSERT INTO public.supplier (supplier_name, contact_person, phone, email, address)
SELECT sample.supplier_name, sample.contact_person, sample.phone, sample.email, sample.address
FROM sample
WHERE NOT EXISTS (
  SELECT 1 FROM public.supplier AS existing WHERE existing.email = sample.email
);

WITH sample(customer_name, phone, address, email) AS (
  VALUES
    ('Sample Customer 01', '09993000001', 'Sample Address 01, Mati City', 'sample.customer.01@example.test'),
    ('Sample Customer 02', '09993000002', 'Sample Address 02, Mati City', 'sample.customer.02@example.test'),
    ('Sample Customer 03', '09993000003', 'Sample Address 03, Mati City', 'sample.customer.03@example.test'),
    ('Sample Customer 04', '09993000004', 'Sample Address 04, Mati City', 'sample.customer.04@example.test'),
    ('Sample Customer 05', '09993000005', 'Sample Address 05, Mati City', 'sample.customer.05@example.test'),
    ('Sample Customer 06', '09993000006', 'Sample Address 06, Mati City', 'sample.customer.06@example.test'),
    ('Sample Customer 07', '09993000007', 'Sample Address 07, Mati City', 'sample.customer.07@example.test'),
    ('Sample Customer 08', '09993000008', 'Sample Address 08, Mati City', 'sample.customer.08@example.test'),
    ('Sample Customer 09', '09993000009', 'Sample Address 09, Mati City', 'sample.customer.09@example.test'),
    ('Sample Customer 10', '09993000010', 'Sample Address 10, Mati City', 'sample.customer.10@example.test')
)
INSERT INTO public.customer (customer_name, phone, address, email)
SELECT sample.customer_name, sample.phone, sample.address, sample.email
FROM sample
WHERE NOT EXISTS (
  SELECT 1 FROM public.customer AS existing WHERE existing.email = sample.email
);

WITH sample(sku, product_name, category_name, supplier_email, material, size_spec, thread_type, grade_type, unit_price) AS (
  VALUES
    ('SAMPLE-BOLT-001', 'Sample Hex Bolt M10 x 40', 'Bolts & Screws', 'sample.supplier.01@example.test', 'Steel', 'M10 x 40 mm', 'Metric coarse', '8.8', 24.00::numeric),
    ('SAMPLE-SCREW-001', 'Sample Machine Screw M5 x 20', 'Bolts & Screws', 'sample.supplier.02@example.test', 'Stainless steel', 'M5 x 20 mm', 'Metric coarse', 'A2', 6.50::numeric),
    ('SAMPLE-NUT-001', 'Sample Hex Nut M10', 'Nuts & Washers', 'sample.supplier.03@example.test', 'Steel', 'M10', 'Metric coarse', '8', 4.25::numeric),
    ('SAMPLE-WASHER-001', 'Sample Flat Washer M10', 'Sample - Washers', 'sample.supplier.04@example.test', 'Steel', 'M10', 'N/A', 'Zinc plated', 2.00::numeric),
    ('SAMPLE-ANCHOR-001', 'Sample Expansion Anchor M8', 'Sample - Anchors', 'sample.supplier.05@example.test', 'Steel', 'M8', 'Metric coarse', 'Zinc plated', 18.00::numeric),
    ('SAMPLE-ROD-001', 'Sample Threaded Rod M12 x 1 m', 'Sample - Threaded Rods', 'sample.supplier.06@example.test', 'Steel', 'M12 x 1 m', 'Metric coarse', '8.8', 165.00::numeric),
    ('SAMPLE-NAIL-001', 'Sample Common Nail 50 mm', 'Sample - Nails', 'sample.supplier.07@example.test', 'Steel', '50 mm', 'N/A', 'Bright finish', 1.25::numeric),
    ('SAMPLE-DRILL-001', 'Sample HSS Drill Bit 6 mm', 'Sample - Drill Bits', 'sample.supplier.08@example.test', 'High-speed steel', '6 mm', 'N/A', 'HSS', 42.00::numeric),
    ('SAMPLE-MEASURE-001', 'Sample Measuring Tape 5 m', 'Sample - Measuring Tools', 'sample.supplier.09@example.test', 'Steel and polymer', '5 m', 'N/A', 'N/A', 125.00::numeric),
    ('SAMPLE-BOLT-002', 'Sample Hex Bolt M12 x 50', 'Bolts & Screws', 'sample.supplier.10@example.test', 'Steel', 'M12 x 50 mm', 'Metric coarse', '8.8', 32.00::numeric)
)
INSERT INTO public.product (
  sku, category_id, supplier_id, product_name, material, size_spec,
  thread_type, grade_type, unit_price, stock_qty, reorder_level
)
SELECT sample.sku, category.category_id, supplier.supplier_id,
       sample.product_name, sample.material, sample.size_spec,
       sample.thread_type, sample.grade_type, sample.unit_price, 100, 10
FROM sample
JOIN public.category AS category ON category.category_name = sample.category_name
JOIN public.supplier AS supplier ON supplier.email = sample.supplier_email
WHERE NOT EXISTS (
  SELECT 1 FROM public.product AS existing WHERE existing.sku = sample.sku
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."user"
    WHERE active AND role IN ('Admin', 'Staff')
  ) THEN
    RAISE EXCEPTION 'Create an Admin or Staff account before loading sample transactions. This file does not create accounts.';
  END IF;
END;
$$;

WITH sample(customer_email, days_ago) AS (
  VALUES
    ('sample.customer.01@example.test', 1),
    ('sample.customer.02@example.test', 2),
    ('sample.customer.03@example.test', 3),
    ('sample.customer.04@example.test', 4),
    ('sample.customer.05@example.test', 5),
    ('sample.customer.06@example.test', 6),
    ('sample.customer.07@example.test', 7),
    ('sample.customer.08@example.test', 8),
    ('sample.customer.09@example.test', 9),
    ('sample.customer.10@example.test', 10)
),
chosen_user AS (
  SELECT user_id
  FROM public."user"
  WHERE active AND role IN ('Admin', 'Staff')
  ORDER BY CASE role WHEN 'Admin' THEN 0 ELSE 1 END, user_id
  LIMIT 1
)
INSERT INTO public.sales_order (customer_id, user_id, order_date, total_amount, payment_method, status)
SELECT customer.customer_id, chosen_user.user_id,
       CURRENT_TIMESTAMP - sample.days_ago * INTERVAL '1 day',
       0, 'Sample Data', 'Completed'
FROM sample
JOIN public.customer AS customer ON customer.email = sample.customer_email
CROSS JOIN chosen_user
WHERE NOT EXISTS (
  SELECT 1 FROM public.sales_order AS existing
  WHERE existing.customer_id = customer.customer_id
    AND existing.payment_method = 'Sample Data'
);

WITH sample(customer_email, sku, quantity) AS (
  VALUES
    ('sample.customer.01@example.test', 'SAMPLE-BOLT-001', 2),
    ('sample.customer.02@example.test', 'SAMPLE-SCREW-001', 4),
    ('sample.customer.03@example.test', 'SAMPLE-NUT-001', 6),
    ('sample.customer.04@example.test', 'SAMPLE-WASHER-001', 8),
    ('sample.customer.05@example.test', 'SAMPLE-ANCHOR-001', 3),
    ('sample.customer.06@example.test', 'SAMPLE-ROD-001', 1),
    ('sample.customer.07@example.test', 'SAMPLE-NAIL-001', 10),
    ('sample.customer.08@example.test', 'SAMPLE-DRILL-001', 2),
    ('sample.customer.09@example.test', 'SAMPLE-MEASURE-001', 1),
    ('sample.customer.10@example.test', 'SAMPLE-BOLT-002', 3)
)
INSERT INTO public.order_item (order_id, product_id, quantity, unit_price, subtotal)
SELECT orders.order_id, product.product_id, sample.quantity,
       product.unit_price, product.unit_price * sample.quantity
FROM sample
JOIN public.customer AS customer ON customer.email = sample.customer_email
JOIN public.sales_order AS orders
  ON orders.customer_id = customer.customer_id
  AND orders.payment_method = 'Sample Data'
JOIN public.product AS product ON product.sku = sample.sku
WHERE NOT EXISTS (
  SELECT 1 FROM public.order_item AS existing
  WHERE existing.order_id = orders.order_id
    AND existing.product_id = product.product_id
);

WITH sample(sku, supplier_email, quantity, cost_per_unit, sample_number) AS (
  VALUES
    ('SAMPLE-BOLT-001', 'sample.supplier.01@example.test', 10, 16.00::numeric, 1),
    ('SAMPLE-SCREW-001', 'sample.supplier.02@example.test', 10, 4.00::numeric, 2),
    ('SAMPLE-NUT-001', 'sample.supplier.03@example.test', 10, 2.50::numeric, 3),
    ('SAMPLE-WASHER-001', 'sample.supplier.04@example.test', 10, 1.00::numeric, 4),
    ('SAMPLE-ANCHOR-001', 'sample.supplier.05@example.test', 10, 12.00::numeric, 5),
    ('SAMPLE-ROD-001', 'sample.supplier.06@example.test', 10, 130.00::numeric, 6),
    ('SAMPLE-NAIL-001', 'sample.supplier.07@example.test', 10, 0.75::numeric, 7),
    ('SAMPLE-DRILL-001', 'sample.supplier.08@example.test', 10, 30.00::numeric, 8),
    ('SAMPLE-MEASURE-001', 'sample.supplier.09@example.test', 10, 90.00::numeric, 9),
    ('SAMPLE-BOLT-002', 'sample.supplier.10@example.test', 10, 22.00::numeric, 10)
),
chosen_user AS (
  SELECT user_id
  FROM public."user"
  WHERE active AND role IN ('Admin', 'Staff')
  ORDER BY CASE role WHEN 'Admin' THEN 0 ELSE 1 END, user_id
  LIMIT 1
)
INSERT INTO public.stock_in (
  product_id, supplier_id, user_id, quantity_added, date_received, cost_per_unit, notes
)
SELECT product.product_id, supplier.supplier_id, chosen_user.user_id,
       sample.quantity, CURRENT_TIMESTAMP - sample.sample_number * INTERVAL '1 day',
       sample.cost_per_unit,
       format('ASSIGNMENT SAMPLE STOCK-IN %s', lpad(sample.sample_number::text, 2, '0'))
FROM sample
JOIN public.product AS product ON product.sku = sample.sku
JOIN public.supplier AS supplier ON supplier.email = sample.supplier_email
CROSS JOIN chosen_user
WHERE NOT EXISTS (
  SELECT 1 FROM public.stock_in AS existing
  WHERE existing.product_id = product.product_id
    AND existing.supplier_id = supplier.supplier_id
    AND existing.notes = format('ASSIGNMENT SAMPLE STOCK-IN %s', lpad(sample.sample_number::text, 2, '0'))
);

SELECT 'category' AS table_name, COUNT(*) AS row_count, COUNT(*) >= 10 AS meets_minimum
FROM public.category
UNION ALL SELECT 'supplier', COUNT(*), COUNT(*) >= 10 FROM public.supplier
UNION ALL SELECT 'customer', COUNT(*), COUNT(*) >= 10 FROM public.customer
UNION ALL SELECT 'product', COUNT(*), COUNT(*) >= 10 FROM public.product
UNION ALL SELECT 'sales_order', COUNT(*), COUNT(*) >= 10 FROM public.sales_order
UNION ALL SELECT 'order_item', COUNT(*), COUNT(*) >= 10 FROM public.order_item
UNION ALL SELECT 'stock_in', COUNT(*), COUNT(*) >= 10 FROM public.stock_in
ORDER BY table_name;

COMMIT;
