-- Keep product availability synchronized with stock quantity.
-- Products with no stock are inactive; products with stock are active.

CREATE OR REPLACE FUNCTION public.fn_sync_product_active_with_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.active := NEW.stock_qty > 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_product_active_with_stock
ON public.product;

CREATE TRIGGER trg_sync_product_active_with_stock
BEFORE INSERT OR UPDATE OF stock_qty, active ON public.product
FOR EACH ROW
EXECUTE FUNCTION public.fn_sync_product_active_with_stock();

UPDATE public.product
SET active = stock_qty > 0
WHERE active IS DISTINCT FROM (stock_qty > 0);
