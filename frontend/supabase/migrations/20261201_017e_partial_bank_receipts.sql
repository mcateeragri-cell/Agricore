begin;
alter table public.finance_bank_invoice_receipts drop constraint if exists finance_bank_invoice_receipts_invoice_id_key;
create index if not exists finance_bank_receipts_invoice_idx on public.finance_bank_invoice_receipts(company_id,invoice_id);
create function public.bank_apply_receipt_017e(p_company uuid,p_user uuid,p_transaction uuid,p_invoice uuid,p_expected_paid numeric,p_expected_total numeric,p_expected_amount numeric) returns void language plpgsql security definer set search_path=public as $$
declare t public.finance_bank_transactions%rowtype; i public.invoices%rowtype; c text; b text; new_paid numeric; ledger_id uuid;
begin
 select * into t from public.finance_bank_transactions where id=p_transaction and company_id=p_company for update;
 if not found or t.reconciliation_status <> 'unmatched' or t.amount<=0 then raise exception 'Receipt unavailable'; end if;
 if exists(select 1 from public.finance_bank_reconciliation_matches where bank_transaction_id=t.id) then raise exception 'Receipt already matched'; end if;
 select * into i from public.invoices where id=p_invoice and company_id=p_company for update;
 if not found or i.status not in ('sent','overdue','part_paid') or coalesce(i.amount_paid,0)<0 or i.total is null or t.amount>i.total-coalesce(i.amount_paid,0) or coalesce(i.amount_paid,0) is distinct from p_expected_paid or i.total is distinct from p_expected_total or t.amount is distinct from p_expected_amount or i.revolut_order_id is not null then raise exception 'Invoice not eligible'; end if;
 if nullif(trim(t.reference),'') is null or lower(trim(t.reference)) is distinct from lower(trim(i.invoice_number)) then raise exception 'Reference mismatch'; end if;
 if (select count(*) from public.invoices where company_id=p_company and lower(trim(invoice_number))=lower(trim(t.reference)))<>1 then raise exception 'Ambiguous reference'; end if;
 select currency_code into c from public.company_settings where company_id=p_company;
 select currency_code,finance_account_id into b,ledger_id from public.finance_bank_accounts where id=t.bank_account_id and company_id=p_company and active;
 if c is null or b is distinct from c or not exists(select 1 from public.finance_profiles where company_id=p_company and base_currency_code=c) then raise exception 'Currency mismatch'; end if;
 if not exists(select 1 from public.finance_accounts where id=ledger_id and company_id=p_company and active and system_key='bank') then raise exception 'Bank must map to the default bank ledger'; end if;
 if exists(select 1 from public.finance_credit_notes where company_id=p_company and invoice_id=i.id and status='issued') then raise exception 'Credited invoice requires manual review'; end if;
 if coalesce(i.amount_paid,0) is distinct from coalesce((select sum(amount) from public.finance_bank_invoice_receipts where company_id=p_company and invoice_id=i.id),0) then raise exception 'Existing non-bank payments require manual review'; end if;
 new_paid := coalesce(i.amount_paid,0)+t.amount;
 insert into public.finance_bank_invoice_receipts(bank_transaction_id,company_id,invoice_id,amount,recorded_by) values(t.id,p_company,i.id,t.amount,p_user);
 if new_paid=i.total then
 update public.invoices set amount_paid=new_paid,status='paid',paid_at=now() where id=i.id and company_id=p_company;
 else
 update public.invoices set amount_paid=new_paid,status='part_paid',paid_at=null where id=i.id and company_id=p_company;
 end if;
 update public.finance_bank_transactions set reconciliation_status='matched',updated_at=now() where id=t.id and company_id=p_company;
end; $$;
revoke all on function public.bank_apply_receipt_017e(uuid,uuid,uuid,uuid,numeric,numeric,numeric) from public,anon,authenticated;
grant execute on function public.bank_apply_receipt_017e(uuid,uuid,uuid,uuid,numeric,numeric,numeric) to service_role;
commit;
