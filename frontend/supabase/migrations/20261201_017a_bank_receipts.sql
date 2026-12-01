begin;
create table public.finance_bank_invoice_receipts (
 bank_transaction_id uuid primary key references public.finance_bank_transactions(id) on delete restrict,
 company_id uuid not null references public.companies(id),
 invoice_id uuid not null unique references public.invoices(id) on delete restrict,
 amount numeric(18,2) not null check(amount>0),
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default now()
);
alter table public.finance_bank_invoice_receipts enable row level security;
revoke all on public.finance_bank_invoice_receipts from anon, authenticated;
grant select,insert on public.finance_bank_invoice_receipts to service_role;
create function public.bank_receipt_guard_017a() returns trigger language plpgsql security definer set search_path=public as $$
begin
 perform 1 from public.finance_bank_transactions where id=new.bank_transaction_id for update;
 if exists(select 1 from public.finance_bank_invoice_receipts where bank_transaction_id=new.bank_transaction_id) then raise exception 'Already allocated to invoice'; end if;
 return new;
end; $$;
create trigger bank_receipt_guard_017a before insert or update on public.finance_bank_reconciliation_matches for each row execute function public.bank_receipt_guard_017a();
create function public.bank_apply_receipt_017a(p_company uuid,p_user uuid,p_transaction uuid,p_invoice uuid) returns void language plpgsql security definer set search_path=public as $$
declare t public.finance_bank_transactions%rowtype; i public.invoices%rowtype; c text; b text;
begin
 select * into t from public.finance_bank_transactions where id=p_transaction and company_id=p_company for update;
 if not found or t.reconciliation_status <> 'unmatched' or t.amount<=0 then raise exception 'Receipt unavailable'; end if;
 if exists(select 1 from public.finance_bank_reconciliation_matches where bank_transaction_id=t.id) then raise exception 'Receipt already matched'; end if;
 select * into i from public.invoices where id=p_invoice and company_id=p_company for update;
 if not found or i.status not in ('sent','overdue') or coalesce(i.amount_paid,0)<>0 or i.total is distinct from t.amount or i.revolut_order_id is not null then raise exception 'Invoice not eligible'; end if;
 if nullif(trim(t.reference),'') is null or lower(trim(t.reference)) is distinct from lower(trim(i.invoice_number)) then raise exception 'Reference mismatch'; end if;
 if (select count(*) from public.invoices where company_id=p_company and lower(trim(invoice_number))=lower(trim(t.reference)))<>1 then raise exception 'Ambiguous reference'; end if;
 select currency_code into c from public.company_settings where company_id=p_company;
 select currency_code into b from public.finance_bank_accounts where id=t.bank_account_id and company_id=p_company and active;
 if c is null or b is distinct from c then raise exception 'Currency mismatch'; end if;
 insert into public.finance_bank_invoice_receipts(bank_transaction_id,company_id,invoice_id,amount,recorded_by) values(t.id,p_company,i.id,t.amount,p_user);
 update public.invoices set amount_paid=t.amount,status='paid',paid_at=now() where id=i.id and company_id=p_company;
 update public.finance_bank_transactions set reconciliation_status='matched',updated_at=now() where id=t.id and company_id=p_company;
end; $$;
revoke all on function public.bank_apply_receipt_017a(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bank_apply_receipt_017a(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.bank_receipt_guard_017a() from public,anon,authenticated;
commit;
