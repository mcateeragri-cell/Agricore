-- Local test only. Abort if legacy reserved balances are not represented by quote rows.
do $$ begin
 if exists(select 1 from public.stock_branch_balances b where b.quantity_reserved <> coalesce((select sum(r.quantity) from public.parts_quote_reservations r where r.company_id=b.company_id and r.branch_id=b.branch_id and r.stock_item_id=b.stock_item_id and r.status='reserved'),0)) then raise exception 'Existing reservation mismatch'; end if;
end $$;
create table public.online_stock_reservations (
 order_id uuid not null, company_id uuid not null references public.companies(id), branch_id uuid not null references public.company_branches(id), stock_item_id uuid not null references public.stock_items(id), quantity integer not null check(quantity between 1 and 10000), status text not null default 'reserved' check(status in ('reserved','released','issued')), created_at timestamptz not null default now(), primary key(company_id,order_id,stock_item_id));
alter table public.online_stock_reservations enable row level security;
revoke all on public.online_stock_reservations from public,anon,authenticated;
grant select on public.online_stock_reservations to service_role;
create index on public.online_stock_reservations(company_id,branch_id,stock_item_id,status);
create or replace function public.agricore_refresh_branch_reserved(p_company uuid,p_branch uuid,p_stock_item uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_reserved numeric(14,3);
begin
 perform 1 from stock_branch_balances where company_id=p_company and branch_id=p_branch and stock_item_id=p_stock_item for update;
 select coalesce(sum(quantity),0) into v_reserved from parts_quote_reservations
 where company_id=p_company and branch_id=p_branch and stock_item_id=p_stock_item and status='reserved';
 select v_reserved+coalesce(sum(quantity),0) into v_reserved from online_stock_reservations where company_id=p_company and branch_id=p_branch and stock_item_id=p_stock_item and status='reserved';
 update stock_branch_balances set quantity_reserved=v_reserved,updated_at=now()
 where company_id=p_company and branch_id=p_branch and stock_item_id=p_stock_item;
end $$;

CREATE OR REPLACE FUNCTION "public"."agricore_invoice_reserved_parts_quote"("p_company" "uuid", "p_quote" "uuid", "p_user" "uuid", "p_invoice_number" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  q record; r record; qi record; v_invoice uuid;
  v_sub numeric(14,2):=0; v_vat numeric(14,2):=0;
  v_net numeric(14,2); v_sort integer:=0;
begin
  select * into q from quotes
  where id=p_quote and company_id=p_company and commercial_type='parts'
  for update;
  if not found then raise exception 'Parts quote not found.'; end if;

  if not exists(
    select 1 from parts_quote_reservations
    where company_id=p_company and quote_id=p_quote and status='reserved'
  ) then raise exception 'This Parts quote has no active stock reservation.'; end if;

  for qi in
    select qi.*,coalesce(si.vat_rate,q.vat_rate,20) line_vat
    from quote_items qi
    left join stock_items si
      on si.id=qi.stock_item_id and si.company_id=p_company
    where qi.company_id=p_company and qi.quote_id=p_quote
  loop
    v_net:=round(coalesce(qi.line_total,coalesce(qi.quantity,0)*coalesce(qi.unit_price,0)),2);
    v_sub:=v_sub+v_net;
    v_vat:=v_vat+round(v_net*(coalesce(qi.line_vat,q.vat_rate,20)/100),2);
  end loop;

  insert into invoices(
    company_id,commercial_type,invoice_number,customer_id,status,issue_date,due_date,
    subtotal,vat_rate,vat_amount,total,amount_paid,notes,payment_terms,created_by
  ) values (
    p_company,'parts',p_invoice_number,q.customer_id,'draft',current_date,current_date+7,
    v_sub,coalesce(q.vat_rate,20),v_vat,v_sub+v_vat,0,
    concat_ws(E'\n',q.customer_notes,'Converted from Parts quote '||coalesce(q.quote_number,p_quote::text)),
    'Payment due within 7 days',p_user
  ) returning id into v_invoice;

  for qi in
    select * from quote_items
    where company_id=p_company and quote_id=p_quote
    order by sort_order,id
  loop
    insert into invoice_items(
      company_id,invoice_id,item_type,source_id,description,quantity,unit_price,line_total,sort_order
    ) values (
      p_company,v_invoice,
      case when qi.item_type='miscellaneous' then 'other' else qi.item_type end,
      qi.stock_item_id,qi.description,qi.quantity,qi.unit_price,qi.line_total,v_sort
    );
    v_sort:=v_sort+1;
  end loop;

  for r in
    select * from parts_quote_reservations
    where company_id=p_company and quote_id=p_quote and status='reserved'
    for update
  loop
    update parts_quote_reservations
      set status='issued',issued_at=now()
      where id=r.id;

    perform agricore_refresh_branch_reserved(p_company,r.branch_id,r.stock_item_id);
    insert into stock_movements(
      company_id,branch_id,stock_item_id,movement_type,quantity,reference,notes,created_by
    ) values (
      p_company,r.branch_id,r.stock_item_id,'counter_sale',-r.quantity,p_invoice_number,
      'Issued from accepted Parts quote',p_user
    );

  end loop;

  update quotes
    set status='accepted',accepted_at=coalesce(accepted_at,now()),updated_at=now()
    where id=p_quote and company_id=p_company;

  return jsonb_build_object(
    'invoice_id',v_invoice,'invoice_number',p_invoice_number,'total',v_sub+v_vat
  );
end $$;

create function public.agricore_online_reserve(p_company uuid,p_branch uuid,p_order uuid,p_lines jsonb) returns void language plpgsql security definer set search_path=public as $$
declare r record; available numeric;
begin
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Invalid lines'; end if;
 if p_company is null or p_order is null then raise exception 'Missing identifiers'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||p_order::text,0));
 if not exists(select 1 from company_branches where id=p_branch and company_id=p_company and active) then raise exception 'Invalid depot'; end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) as x(stock_item_id uuid,quantity integer) where stock_item_id is null or quantity is null or quantity not between 1 and 10000) then raise exception 'Invalid line'; end if;
 if exists(select 1 from online_stock_reservations where company_id=p_company and order_id=p_order) then raise exception 'Order already exists'; end if;
 for r in select stock_item_id,sum(quantity)::integer quantity from jsonb_to_recordset(p_lines) as x(stock_item_id uuid,quantity integer) group by stock_item_id order by stock_item_id loop
 if r.quantity is null or r.quantity not between 1 and 10000 then raise exception 'Invalid quantity'; end if;
 if not exists(select 1 from stock_items where id=r.stock_item_id and company_id=p_company and active and online_enabled and online_price>0) then raise exception 'Item unavailable'; end if;
 select quantity_in_stock-quantity_reserved into available from stock_branch_balances where company_id=p_company and branch_id=p_branch and stock_item_id=r.stock_item_id for update;
 if coalesce(available,0)<r.quantity then raise exception 'Insufficient stock'; end if;
 insert into online_stock_reservations(order_id,company_id,branch_id,stock_item_id,quantity) values(p_order,p_company,p_branch,r.stock_item_id,r.quantity);
 perform agricore_refresh_branch_reserved(p_company,p_branch,r.stock_item_id);
 end loop;
end $$;
create function public.agricore_online_finish(p_company uuid,p_order uuid,p_paid boolean) returns void language plpgsql security definer set search_path=public as $$
declare r record; target text;
begin
 if p_paid is null then raise exception 'Missing outcome'; end if;
 target:=case when p_paid then 'issued' else 'released' end;
 if p_company is null or p_order is null then raise exception 'Missing identifiers'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||p_order::text,0));
 if not exists(select 1 from online_stock_reservations where company_id=p_company and order_id=p_order) then raise exception 'Unknown order'; end if;
 for r in select * from online_stock_reservations where company_id=p_company and order_id=p_order order by stock_item_id for update loop
 if r.status=target then continue; end if;
 if r.status<>'reserved' then raise exception 'Conflicting order outcome'; end if;
 perform 1 from stock_branch_balances where company_id=p_company and branch_id=r.branch_id and stock_item_id=r.stock_item_id for update;
 update online_stock_reservations set status=target where company_id=p_company and order_id=p_order and stock_item_id=r.stock_item_id;
 perform agricore_refresh_branch_reserved(p_company,r.branch_id,r.stock_item_id);
 if p_paid then insert into stock_movements(company_id,branch_id,stock_item_id,movement_type,quantity,reference,notes) values(p_company,r.branch_id,r.stock_item_id,'counter_sale',-r.quantity,p_order::text,'Online order'); end if;
 end loop;
end $$;
revoke all on function public.agricore_online_reserve(uuid,uuid,uuid,jsonb),public.agricore_online_finish(uuid,uuid,boolean),public.agricore_refresh_branch_reserved(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.agricore_online_reserve(uuid,uuid,uuid,jsonb),public.agricore_online_finish(uuid,uuid,boolean),public.agricore_refresh_branch_reserved(uuid,uuid,uuid) to service_role;
