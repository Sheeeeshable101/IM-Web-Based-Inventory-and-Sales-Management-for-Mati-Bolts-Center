-- Prevent customer accounts with incomplete contact details from placing orders.
-- Staff and admin-created orders are unaffected.

CREATE OR REPLACE FUNCTION public.fn_enforce_customer_contact_before_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  customer_role text;
  customer_record public.customer%ROWTYPE;
BEGIN
  SELECT role
  INTO customer_role
  FROM public."user"
  WHERE user_id = NEW.user_id;

  IF customer_role = 'Customer' THEN
    IF NEW.customer_id IS NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Complete your phone number, email address, and delivery address before placing an order.';
    END IF;

    SELECT *
    INTO customer_record
    FROM public.customer
    WHERE customer_id = NEW.customer_id;

    IF NOT FOUND
       OR NULLIF(BTRIM(customer_record.phone), '') IS NULL
       OR NULLIF(BTRIM(customer_record.email), '') IS NULL
       OR NULLIF(BTRIM(customer_record.address), '') IS NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Complete your phone number, email address, and delivery address before placing an order.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_require_customer_contact_before_order
ON public.sales_order;

CREATE TRIGGER trg_require_customer_contact_before_order
BEFORE INSERT ON public.sales_order
FOR EACH ROW
EXECUTE FUNCTION public.fn_enforce_customer_contact_before_order();
