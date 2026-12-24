begin;
create table public.connect_fault_state (
 device_id uuid not null references public.connect_devices(id) on delete cascade,
 can_channel integer not null check(can_channel between 1 and 4),
 ecu integer not null check(ecu between 0 and 253),
 spn integer not null check(spn between 0 and 524287),
 fmi integer not null check(fmi between 0 and 31),
 active boolean not null,
 recorded_ms numeric not null,
 primary key(device_id,can_channel,ecu,spn,fmi)
);
alter table public.connect_fault_state enable row level security;
revoke all on public.connect_fault_state from public,anon,authenticated;
grant select,insert,update,delete on public.connect_fault_state to service_role;
create or replace function public.agricore_connect_fault_notice() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare d record; p jsonb; recorded numeric; timing text; changed integer;
begin
 if new.record_type <> 2 then return new; end if;
 p := new.payload;
 if coalesce(p->>'event','') not in ('new','updated','restored','cleared') then return new; end if;
 if coalesce(p->>'can_channel','') !~ '^[1-4]$' or coalesce(p->>'source_address','') !~ '^[0-9]{1,3}$' or coalesce(p->>'spn','') !~ '^[0-9]{1,6}$' or coalesce(p->>'fmi','') !~ '^[0-9]{1,2}$' then return new; end if;
 if (p->>'source_address')::int > 253 or (p->>'spn')::int > 524287 or (p->>'fmi')::int > 31 then return new; end if;
 select dev.company_id, m.branch_id, m.make, m.model, dev.commissioned_at into d
 from public.connect_devices dev join public.machines m on m.id=dev.machine_id and m.company_id=dev.company_id
 where dev.id=new.device_id and dev.company_id='18c78907-3f06-4b15-8151-921a31a157f6'::uuid and dev.enabled and dev.alerts_enabled and not dev.is_simulated and dev.commissioned_at is not null;
 if not found then return new; end if;
 timing := 'Recording time unknown; current fault status unverified.';
 if coalesce(new.utc_ms,'') ~ '^[0-9]{13}$' then
 recorded := new.utc_ms::numeric;
 if recorded < extract(epoch from d.commissioned_at)*1000 then return new; end if;
 if recorded between extract(epoch from now()-interval '2 minutes')*1000 and extract(epoch from now()+interval '1 minute')*1000 then
 timing := 'Recently recorded; check current fault status.';
 elsif recorded < extract(epoch from now()-interval '2 minutes')*1000 then
 timing := 'Historical upload; current fault status unverified.';
 else timing := 'Device clock unverified; current fault status unverified.'; end if;
 end if;
 if timing = 'Recently recorded; check current fault status.' then
   -- Serialize transitions for the same physical fault, including across boots.
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.device_id::text||':'||(p->>'can_channel')||':'||(p->>'source_address')||':'||(p->>'spn')||':'||(p->>'fmi'),0));
   select case when active then 1 else 0 end into changed from public.connect_fault_state
    where device_id=new.device_id and can_channel=(p->>'can_channel')::int and ecu=(p->>'source_address')::int and spn=(p->>'spn')::int and fmi=(p->>'fmi')::int;
   insert into public.connect_fault_state(device_id,can_channel,ecu,spn,fmi,active,recorded_ms)
   values(new.device_id,(p->>'can_channel')::int,(p->>'source_address')::int,(p->>'spn')::int,(p->>'fmi')::int,p->>'event' <> 'cleared',recorded)
   on conflict(device_id,can_channel,ecu,spn,fmi) do update set active=excluded.active,recorded_ms=excluded.recorded_ms
   where connect_fault_state.recorded_ms < excluded.recorded_ms;
   if not found or p->>'event' = 'cleared' or changed = 1 then return new; end if;
 else
   -- Old or unverified clocks must not reopen or clear a current fault.
   return new;
 end if;
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority)
 values(d.company_id,d.branch_id,'connect_fault',md5(new.device_id::text||':'||new.boot_id||':'||new.sequence)::uuid,
 coalesce(d.make,'Machine')||' '||coalesce(d.model,'')||' — fault reported',
 'SPN '||(p->>'spn')||' / FMI '||(p->>'fmi')||' | CAN '||(p->>'can_channel')||' | ECU address '||(p->>'source_address')||'. '||timing,'normal')
 on conflict(company_id,category,source_id) do nothing;
 return new;
end; $$;
revoke all on function public.agricore_connect_fault_notice() from public, anon, authenticated;
grant execute on function public.agricore_connect_fault_notice() to service_role;
commit;
