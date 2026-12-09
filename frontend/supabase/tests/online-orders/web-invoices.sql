-- Local sandbox only. Requires reservation-local.sql.
BEGIN;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS sales_channel text NOT NULL DEFAULT 'offline';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS online_order_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_online_order_unique ON public.invoices(company_id,online_order_id) WHERE online_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_web_payment_unique ON public.invoices(stripe_payment_intent_id) WHERE sales_channel='web';
CREATE SEQUENCE IF NOT EXISTS public.web_invoice_number_seq;
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS invoice_id uuid;
CREATE OR REPLACE FUNCTION public.sandbox_web_invoice(p_order uuid,p_session text,p_intent text,p_name text,p_email text,p_billing text,p_shipping jsonb,p_review boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.shop_orders%ROWTYPE; c constant uuid:='11111111-1111-4111-8111-111111111111'; b constant uuid:='22222222-2222-4222-8222-222222222222'; inv uuid; cust uuid; r record; net integer; vat integer; used integer:=0; line_net integer; n integer:=0; num text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM companies WHERE id=c) THEN RAISE EXCEPTION 'Test company missing'; END IF;
 IF p_session IS NULL OR p_session NOT LIKE 'cs_test_%' OR p_intent IS NULL OR p_intent NOT LIKE 'pi_%' OR p_review IS NULL THEN RAISE EXCEPTION 'Invalid payment'; END IF;
 SELECT * INTO STRICT o FROM shop_orders WHERE id=p_order FOR UPDATE;
 IF o.stripe_session IS DISTINCT FROM p_session THEN RAISE EXCEPTION 'Session mismatch'; END IF;
 IF o.invoice_id IS NOT NULL THEN
 IF NOT EXISTS(SELECT 1 FROM invoices WHERE id=o.invoice_id AND company_id=c AND stripe_payment_intent_id=p_intent) THEN RAISE EXCEPTION 'Invoice mismatch'; END IF;
 RETURN o.invoice_id; END IF;
 IF o.status<>'pending' OR o.bridge_state<>'session_created' OR o.tax_snapshot->>'mode' IS DISTINCT FROM 'registered' OR o.tax_snapshot->>'currency' IS DISTINCT FROM 'GBP' THEN RAISE EXCEPTION 'Unsupported order'; END IF;
 vat:=(o.tax_snapshot->>'vat_pence')::integer; net:=o.total_pence-vat;
 IF vat IS NULL OR vat<0 OR net<0 OR (o.tax_snapshot->>'total_pence')::integer IS DISTINCT FROM o.total_pence OR abs(vat-round(o.total_pence/6.0))>1 THEN RAISE EXCEPTION 'Tax mismatch'; END IF;
 IF jsonb_typeof(o.items) IS DISTINCT FROM 'array' OR jsonb_array_length(o.items) NOT BETWEEN 1 AND 50 OR o.delivery_pence IS NULL OR o.delivery_pence<0 THEN RAISE EXCEPTION 'Invalid items'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(o.items) x(id text,quantity integer,price integer) WHERE id IS NULL OR id NOT LIKE 'agricore:%' OR quantity IS NULL OR quantity<1 OR price IS NULL OR price<0) THEN RAISE EXCEPTION 'Invalid item'; END IF;
 IF (SELECT sum(price::bigint*quantity) FROM jsonb_to_recordset(o.items) x(price integer,quantity integer))+o.delivery_pence<>o.total_pence THEN RAISE EXCEPTION 'Total mismatch'; END IF;
 IF EXISTS((SELECT substring(id from 10)::uuid,sum(quantity) FROM jsonb_to_recordset(o.items) x(id text,quantity integer) GROUP BY 1 EXCEPT SELECT stock_item_id,quantity::bigint FROM online_stock_reservations WHERE company_id=c AND branch_id=b AND order_id=p_order AND status='reserved') UNION ALL (SELECT stock_item_id,quantity::bigint FROM online_stock_reservations WHERE company_id=c AND branch_id=b AND order_id=p_order AND status='reserved' EXCEPT SELECT substring(id from 10)::uuid,sum(quantity) FROM jsonb_to_recordset(o.items) x(id text,quantity integer) GROUP BY 1)) THEN RAISE EXCEPTION 'Reservation mismatch'; END IF;
 -- Create a distinct customer for the sandbox; avoid unsafe email-only merging.
 INSERT INTO customers(company_id,branch_id,contact_name,customer_type,email,address) VALUES(c,b,coalesce(nullif(p_name,''),'Online customer'),'Online',p_email,p_billing) RETURNING id INTO cust;
 num:='WEB-'||to_char(nextval('public.web_invoice_number_seq'),'FM0000000000');
 INSERT INTO invoices(company_id,branch_id,customer_id,invoice_number,status,issue_date,due_date,subtotal,vat_rate,vat_amount,total,amount_paid,customer_name,customer_email,billing_address,payment_terms,paid_at,payment_provider,payment_method,commercial_type,sales_channel,online_order_id,stripe_checkout_session_id,stripe_payment_intent_id) VALUES(c,b,cust,num,'draft',current_date,current_date,net/100.0,20,vat/100.0,o.total_pence/100.0,0,p_name,p_email,p_billing,'Paid online',now(),'stripe','card','parts','web',p_order,p_session,p_intent) RETURNING id INTO inv;
 FOR r IN SELECT * FROM jsonb_to_recordset(o.items) x(id text,sku text,name text,quantity integer,price integer) LOOP
 n:=n+1; line_net:=round(r.price::numeric*r.quantity/1.2); used:=used+line_net;
 INSERT INTO invoice_items(company_id,invoice_id,item_type,source_id,description,quantity,unit_price,line_total,sort_order) VALUES(c,inv,'part',substring(r.id from 10)::uuid,concat(r.sku,' - ',r.name),r.quantity,line_net/100.0/r.quantity,line_net/100.0,n);
 END LOOP;
 IF net-used<0 THEN RAISE EXCEPTION 'Rounding mismatch'; END IF;
 INSERT INTO invoice_items(company_id,invoice_id,item_type,description,quantity,unit_price,line_total,sort_order) VALUES(c,inv,'other',coalesce(o.delivery_service,'Delivery'),1,(net-used)/100.0,(net-used)/100.0,n+1);
 PERFORM agricore_online_finish(c,p_order,true);
 UPDATE invoices SET status='paid',amount_paid=total WHERE id=inv;
 UPDATE shop_orders SET invoice_id=inv,status=CASE WHEN p_review THEN 'paid_stock_review' ELSE 'paid' END,bridge_state='issued',shipping=p_shipping WHERE id=p_order;
 RETURN inv;
END $$;
REVOKE ALL ON FUNCTION public.sandbox_web_invoice(uuid,text,text,text,text,text,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sandbox_web_invoice(uuid,text,text,text,text,text,jsonb,boolean) TO service_role;
COMMIT;

