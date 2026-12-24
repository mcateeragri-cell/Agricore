begin;
create table public.connect_notification_links(event_id uuid primary key references public.agricore_notification_events(id) on delete cascade,company_id uuid not null,machine_id uuid not null references public.machines(id) on delete cascade);
alter table public.connect_notification_links enable row level security;
revoke all on public.connect_notification_links from public,anon,authenticated;
grant select,insert,update,delete on public.connect_notification_links to service_role;
alter table public.agricore_notification_events drop constraint agricore_notification_events_category_check;
alter table public.agricore_notification_events add constraint agricore_notification_events_category_check check(category in ('website_enquiry','breakdown','daily_check','hours','quote_response','customer_request','connect_offline','connect_fault','connect_service','connect_geofence'));
create or replace function public.agricore_connect_fault_notice() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare d record; p jsonb; recorded numeric; timing text; changed integer; notice_id uuid;
begin
 if new.record_type <> 2 then return new; end if;
 p := new.payload;
 if coalesce(p->>'event','') not in ('new','updated','restored','cleared') then return new; end if;
 if coalesce(p->>'can_channel','') !~ '^[1-4]$' or coalesce(p->>'source_address','') !~ '^[0-9]{1,3}$' or coalesce(p->>'spn','') !~ '^[0-9]{1,6}$' or coalesce(p->>'fmi','') !~ '^[0-9]{1,2}$' then return new; end if;
 if (p->>'source_address')::int > 253 or (p->>'spn')::int > 524287 or (p->>'fmi')::int > 31 then return new; end if;
 select dev.company_id, m.id as machine_id, m.branch_id, m.make, m.model, dev.commissioned_at into d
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
 if timing in ('Recently recorded; check current fault status.','Historical upload; current fault status unverified.') then
   -- Serialize transitions for the same physical fault, including across boots.
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.device_id::text||':'||(p->>'can_channel')||':'||(p->>'source_address')||':'||(p->>'spn')||':'||(p->>'fmi'),0));
   select case when active then 1 else 0 end into changed from public.connect_fault_state
    where device_id=new.device_id and can_channel=(p->>'can_channel')::int and ecu=(p->>'source_address')::int and spn=(p->>'spn')::int and fmi=(p->>'fmi')::int;
   insert into public.connect_fault_state(device_id,can_channel,ecu,spn,fmi,active,recorded_ms)
   values(new.device_id,(p->>'can_channel')::int,(p->>'source_address')::int,(p->>'spn')::int,(p->>'fmi')::int,p->>'event' <> 'cleared',recorded)
   on conflict(device_id,can_channel,ecu,spn,fmi) do update set active=excluded.active,recorded_ms=excluded.recorded_ms
   where connect_fault_state.recorded_ms < excluded.recorded_ms;
   if not found or p->>'event' = 'cleared' or changed = 1 or timing <> 'Recently recorded; check current fault status.' then return new; end if;
 else
   -- Old or unverified clocks must not reopen or clear a current fault.
   return new;
 end if;
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority)
 values(d.company_id,d.branch_id,'connect_fault',md5(new.device_id::text||':'||new.boot_id||':'||new.sequence)::uuid,
 coalesce(d.make,'Machine')||' '||coalesce(d.model,'')||' — fault reported',
 'SPN '||(p->>'spn')||' / FMI '||(p->>'fmi')||' | CAN '||(p->>'can_channel')||' | ECU address '||(p->>'source_address')||'. '||timing,'normal')
 on conflict(company_id,category,source_id) do nothing returning id into notice_id;
 if notice_id is not null then insert into public.connect_notification_links(event_id,company_id,machine_id) values(notice_id,d.company_id,d.machine_id); end if;
 return new;
end; $$;

create function public.agricore_connect_scan_service() returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 with candidates as (
 select s.*,m.branch_id from public.connect_service_status s join public.machines m on m.id=s.machine_id and m.company_id=s.company_id join public.connect_devices d on d.machine_id=m.id and d.company_id=m.company_id
 where s.company_id='18c78907-3f06-4b15-8151-921a31a157f6'::uuid and d.enabled and d.alerts_enabled and not d.is_simulated and d.commissioned_at is not null and s.service_status in ('due','overdue')
 ), inserted as (
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority)
 select company_id,branch_id,'connect_service',md5(assignment_id::text||':'||coalesce(next_service_hours::text,'')||':'||coalesce(next_service_date::text,''))::uuid,coalesce(make,'Machine')||' '||coalesce(model,'')||' — service due',service_name||': due according to existing service programme records. Confirm hours before scheduling.','normal' from candidates
 on conflict(company_id,category,source_id) do nothing returning id,company_id,source_id
 ) insert into public.connect_notification_links(event_id,company_id,machine_id)
 select i.id,i.company_id,c.machine_id from inserted i join candidates c on i.source_id=md5(c.assignment_id::text||':'||coalesce(c.next_service_hours::text,'')||':'||coalesce(c.next_service_date::text,''))::uuid;
 get diagnostics n=row_count;return n;
end;$$;
revoke all on function public.agricore_connect_scan_service() from public,anon,authenticated;
grant execute on function public.agricore_connect_scan_service() to service_role;
commit;
