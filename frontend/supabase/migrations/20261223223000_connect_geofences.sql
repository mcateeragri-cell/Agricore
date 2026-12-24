begin;
create table public.connect_geofences (
 machine_id uuid primary key references public.machines(id) on delete cascade,
 company_id uuid not null,
 latitude double precision not null check (latitude between -90 and 90),
 longitude double precision not null check (longitude between -180 and 180),
 radius_m double precision not null check (radius_m between 50 and 100000),
 updated_at timestamptz not null default now()
);
alter table public.connect_geofences enable row level security;
revoke all on public.connect_geofences from public, anon, authenticated;
grant select, insert, update, delete on public.connect_geofences to service_role;
commit;
