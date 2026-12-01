begin;
create table if not exists public.finance_bank_connection_preferences (
 company_id uuid not null references public.companies(id) on delete cascade,
 bank_account_id uuid not null references public.finance_bank_accounts(id) on delete cascade,
 provider text not null check (provider in ('manual','revolut','open_banking')),
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 primary key(company_id,bank_account_id)
);
alter table public.finance_bank_connection_preferences enable row level security;
revoke all on public.finance_bank_connection_preferences from public, anon, authenticated;
grant select,insert,update,delete on public.finance_bank_connection_preferences to service_role;
commit;
