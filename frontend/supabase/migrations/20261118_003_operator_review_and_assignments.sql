-- Apply after 20261118_002. Machine access is explicit and never grants access to other companies' private jobs.
create table if not exists public.machine_company_assignments (
 id uuid primary key default gen_random_uuid(),
 machine_id uuid not null references public.machines(id) on delete cascade,
 owner_company_id uuid not null references public.companies(id) on delete cascade,
 assigned_company_id uuid not null references public.companies(id) on delete cascade,
 can_view_machine boolean not null default true,
 can_receive_breakdowns boolean not null default false,
 can_view_operator_reports boolean not null default false,
 enabled boolean not null default true,
 created_at timestamptz not null default now(),
 unique(machine_id,assigned_company_id),
 constraint no_self_assignment check(owner_company_id <> assigned_company_id)
);
create index if not exists machine_company_assignments_assigned_idx on public.machine_company_assignments(assigned_company_id,machine_id) where enabled;
alter table public.machine_company_assignments enable row level security;
revoke all on public.machine_company_assignments from anon,authenticated;
create or replace function public.enforce_machine_assignment_owner() returns trigger language plpgsql set search_path=public as $$
begin
 if not exists(select 1 from public.machines m where m.id=new.machine_id and m.company_id=new.owner_company_id) then
  raise exception 'Owner company mismatch';
 end if;
 return new;
end $$;
drop trigger if exists enforce_machine_assignment_owner_trigger on public.machine_company_assignments;
create trigger enforce_machine_assignment_owner_trigger before insert or update on public.machine_company_assignments for each row execute function public.enforce_machine_assignment_owner();
-- Pending operator reports remain private. An authenticated API enforces assignment and company scope.
