INSERT INTO public.category (category_name, description) VALUES
  ('Bolts & Screws', 'Bolts, screws, and related fasteners'),
  ('Nuts & Washers', 'Nuts, washers, and related hardware'),
  ('Tools', 'Hand tools and accessories'),
  ('Other', 'Other inventory items')
ON CONFLICT (category_name) DO NOTHING;
