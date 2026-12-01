-- Apply AFTER 20261118_001_machine_public_passports.sql.
-- Private, server-service-role-only tables; no public client policies.
create table if not exists public.machine_operator_settings (
 machine_id uuid primary key references public.machines(id) on delete cascade,
 company_id uuid not null references public.companies(id) on delete cascade,
 pin_hash text not null,
 updated_at timestamptz not null default now()
);
create table if not exists public.machine_operator_submissions (
 id uuid primary key default gen_random_uuid(),
 machine_id uuid not null references public.machines(id) on delete cascade,
 company_id uuid not null references public.companies(id) on delete cascade,
 kind text not null check (kind in ('hours','daily_check','breakdown')),
 operator_name text not null,
 hours numeric(12,1),
 checks jsonb,
 description text,
 severity text check (severity in ('low','medium','high','critical')),
 status text not null default 'pending' check (status in ('pending','reviewed','rejected')),
 created_at timestamptz not null default now(),
 constraint operator_hours_nonnegative check (hours is null or (hours >= 0 and hours <= 9999999))
);
create index if not exists machine_operator_submissions_machine_idx on public.machine_operator_submissions(machine_id, created_at desc);
create table if not exists public.machine_operator_attempts (
 id bigint generated always as identity primary key,
 machine_id uuid not null references public.machines(id) on delete cascade,
 ip_digest text not null,
 created_at timestamptz not null default now()
);
create index if not exists machine_operator_attempts_idx on public.machine_operator_attempts(machine_id,ip_digest,created_at desc);
alter table public.machine_operator_settings enable row level security;
alter table public.machine_operator_submissions enable row level security;
alter table public.machine_operator_attempts enable row level security;
revoke all on public.machine_operator_settings from anon,authenticated;
revoke all on public.machine_operator_submissions from anon,authenticated;
revoke all on public.machine_operator_attempts from anon,authenticated;
-- Apply an additional database-level ownership invariant to new/updated passport rows.
create or replace function public.enforce_machine_passport_company() returns trigger
language plpgsql set search_path = public as $$
begin
 if not exists (select 1 from public.machines m where m.id = new.machine_id and m.company_id = new.company_id) then
  raise exception 'Passport company does not own machine';
 end if;
 return new;
end $$;
drop trigger if exists enforce_machine_passport_company_trigger on public.machine_public_passports;
create trigger enforce_machine_passport_company_trigger before insert or update on public.machine_public_passports
for each row execute function public.enforce_machine_passport_company();
