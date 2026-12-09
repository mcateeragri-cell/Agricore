BEGIN;
DO $$
DECLARE c uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); o2 uuid:=gen_random_uuid(); lines jsonb; rejected boolean:=false;
BEGIN
 INSERT INTO public.companies(id,company_name,slug,billing_mode) VALUES(c,'Local reservation test',c::text,'internal');
 INSERT INTO public.company_branches(id,company_id,code,name) VALUES(b,c,'TEST','Test depot');
 INSERT INTO public.stock_items(id,company_id,branch_id,description,part_number,quantity_in_stock,online_enabled,online_price) VALUES(i,c,b,'Test filter','TEST',10,true,30);
 lines:=jsonb_build_array(jsonb_build_object('stock_item_id',i,'quantity',7));
 PERFORM public.agricore_online_reserve(c,b,o,lines);
 IF NOT EXISTS(SELECT 1 FROM public.stock_branch_balances WHERE stock_item_id=i AND quantity_in_stock=10 AND quantity_reserved=7) THEN RAISE EXCEPTION 'Reserve assertion failed'; END IF;
 BEGIN
 PERFORM public.agricore_online_reserve(c,b,o2,lines);
 EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Insufficient stock' THEN RAISE; END IF; rejected:=true;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'Oversell accepted'; END IF;
 PERFORM public.agricore_online_finish(c,o,true);
 PERFORM public.agricore_online_finish(c,o,true);
 IF NOT EXISTS(SELECT 1 FROM public.stock_branch_balances WHERE stock_item_id=i AND quantity_in_stock=3 AND quantity_reserved=0) THEN RAISE EXCEPTION 'Payment assertion failed'; END IF;
 IF (SELECT count(*) FROM public.stock_movements WHERE stock_item_id=i AND reference=o::text)<>1 THEN RAISE EXCEPTION 'Duplicate movement'; END IF;
 PERFORM public.agricore_online_reserve(c,b,o2,jsonb_build_array(jsonb_build_object('stock_item_id',i,'quantity',3)));
 PERFORM public.agricore_online_finish(c,o2,false);
 IF NOT EXISTS(SELECT 1 FROM public.stock_branch_balances WHERE stock_item_id=i AND quantity_in_stock=3 AND quantity_reserved=0) THEN RAISE EXCEPTION 'Release assertion failed'; END IF;
 RAISE NOTICE 'PASS: reserve, oversell rejection, paid deduction, duplicate payment, release';
END $$;
ROLLBACK;
