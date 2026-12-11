begin;
create table public.connect_devices (
 id uuid primary key default gen_random_uuid(), company_id uuid not null, machine_id uuid not null references public.machines(id) on delete cascade,
 token_hash text not null unique, enabled boolean not null default true, created_at timestamptz not null default now(), unique(machine_id)
);
create table public.connect_samples (
 id bigint generated always as identity primary key, device_id uuid not null references public.connect_devices(id) on delete cascade,
 recorded_at timestamptz not null, received_at timestamptz not null default now(), latitude double precision not null check(latitude between -90 and 90), longitude double precision not null check(longitude between -180 and 180),
 rpm double precision, engine_hours double precision, fuel_percent double precision, speed_kph double precision, coolant_c double precision, fuel_lph double precision, adblue_percent double precision,
 networks jsonb not null default '[]', faults jsonb not null default '[]', unique(device_id,recorded_at)
);
create index connect_samples_history on public.connect_samples(device_id,recorded_at desc);
alter table public.connect_devices enable row level security;
alter table public.connect_samples enable row level security;
revoke all on public.connect_devices, public.connect_samples from anon, authenticated;
grant all on public.connect_devices, public.connect_samples to service_role;
create view public.connect_latest with (security_invoker=true) as select distinct on(device_id) * from public.connect_samples order by device_id,recorded_at desc;
revoke all on public.connect_latest from anon, authenticated;
grant select on public.connect_latest to service_role;
commit;
