begin;
create table public.customer_portal_settings (
 company_id uuid primary key references public.companies(id) on delete cascade,
 enabled boolean not null default false
);
create table public.customer_portal_members (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 customer_id uuid not null references public.customers(id) on delete cascade,
 email text not null check (email = lower(trim(email)) and length(email) <= 254),
 user_id uuid references auth.users(id) on delete cascade,
 enabled boolean not null default true,
 invited_at timestamptz not null default now(),
 expires_at timestamptz not null default (now() + interval '7 days'),
 invited_by uuid references auth.users(id) on delete set null,
 unique(company_id, customer_id, email)
);
create index customer_portal_email_idx on public.customer_portal_members(email);
alter table public.customer_portal_settings enable row level security;
alter table public.customer_portal_members enable row level security;
revoke all on public.customer_portal_settings, public.customer_portal_members from public, anon, authenticated;
grant select, insert, update, delete on public.customer_portal_settings, public.customer_portal_members to service_role;
commit;
