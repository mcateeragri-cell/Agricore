begin;
create table public.connect_boundary_state (
 device_id uuid primary key references public.connect_devices(id) on delete cascade,
 fence_version timestamptz not null, recorded_ms bigint not null,
 latitude double precision not null, longitude double precision not null, inside boolean
);
create table public.connect_stop_lamp_state (
 device_id uuid references public.connect_devices(id) on delete cascade,
 channel integer not null, ecu integer not null, recorded_ms bigint not null, active boolean not null,
 primary key(device_id,channel,ecu)
);
alter table public.connect_boundary_state enable row level security;
alter table public.connect_stop_lamp_state enable row level security;
revoke all on public.connect_boundary_state,public.connect_stop_lamp_state from public,anon,authenticated;
grant select,insert,update,delete on public.connect_boundary_state,public.connect_stop_lamp_state to service_role;
create function public.agricore_connect_live_events() returns trigger language plpgsql security invoker set search_path='' as $$
declare d record; f record; old_fix record; old_lamp record; p jsonb:=new.payload; t bigint; lat double precision; lon double precision; dist double precision; travel double precision; inside_now boolean; notice_id uuid; category_name text; message text; priority_name text:='normal'; ch integer; ecu_id integer; lamp boolean;
begin
 if new.record_type not in (2,4) or coalesce(new.utc_ms,'') !~ '^[0-9]{13}$' or p->>'simulated'='true' then return new; end if;
 t:=new.utc_ms::bigint;
 if t < extract(epoch from now()-interval '2 minutes')*1000 or t > extract(epoch from now())*1000 then return new; end if;
 select dev.company_id,m.id machine_id,m.branch_id,m.make,m.model,dev.commissioned_at into d from public.connect_devices dev join public.machines m on m.id=dev.machine_id and m.company_id=dev.company_id where dev.id=new.device_id and dev.company_id='18c78907-3f06-4b15-8151-921a31a157f6'::uuid and dev.enabled and dev.alerts_enabled and not dev.is_simulated and dev.commissioned_at is not null;
 if not found or t<extract(epoch from d.commissioned_at)*1000 then return new; end if;
 if new.record_type=4 then
  if jsonb_typeof(p->'latitude') is distinct from 'number' or jsonb_typeof(p->'longitude') is distinct from 'number' then return new; end if;
  if (p->>'latitude')::numeric not between -90 and 90 or (p->>'longitude')::numeric not between -180 and 180 then return new; end if;
  lat:=(p->>'latitude')::double precision;lon:=(p->>'longitude')::double precision;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fence:'||new.device_id::text,0));
  select * into f from public.connect_geofences where machine_id=d.machine_id and company_id=d.company_id;
  if not found or t<extract(epoch from f.updated_at)*1000 then return new; end if;
  select * into old_fix from public.connect_boundary_state where device_id=new.device_id;
  if found and t<=old_fix.recorded_ms then return new; end if;
  dist:=12742000*asin(sqrt(least(1.0,power(sin(radians(lat-f.latitude)/2),2)+cos(radians(lat))*cos(radians(f.latitude))*power(sin(radians(lon-f.longitude)/2),2))));
  inside_now:=case when dist<f.radius_m-20 then true when dist>f.radius_m+20 then false else null end;
  if old_fix.recorded_ms is not null and old_fix.fence_version=f.updated_at and t-old_fix.recorded_ms<=300000 then
   travel:=12742000*asin(sqrt(least(1.0,power(sin(radians(lat-old_fix.latitude)/2),2)+cos(radians(lat))*cos(radians(old_fix.latitude))*power(sin(radians(lon-old_fix.longitude)/2),2))));
   if travel/(t-old_fix.recorded_ms)*3600<=150 then
    inside_now:=coalesce(inside_now,old_fix.inside);
    if old_fix.inside is not null and inside_now is distinct from old_fix.inside then category_name:='connect_geofence';message:=case when inside_now then 'Entered saved boundary.' else 'Exited saved boundary.' end;end if;
   end if;
  end if;
  insert into public.connect_boundary_state values(new.device_id,f.updated_at,t,lat,lon,inside_now) on conflict(device_id) do update set fence_version=excluded.fence_version,recorded_ms=excluded.recorded_ms,latitude=excluded.latitude,longitude=excluded.longitude,inside=excluded.inside;
 else
  if p->>'event' is distinct from 'lamps' or coalesce(p->>'can_channel','') !~ '^[1-4]$' or coalesce(p->>'source_address','') !~ '^[0-9]{1,3}$' or coalesce(p->>'red_stop','') not in ('0','1') then return new;end if;
  ch:=(p->>'can_channel')::int;ecu_id:=(p->>'source_address')::int;if ecu_id>253 then return new;end if;
  lamp:=p->>'red_stop'='1';
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lamp:'||new.device_id::text||':'||ch||':'||ecu_id,0));
  select * into old_lamp from public.connect_stop_lamp_state where device_id=new.device_id and channel=ch and ecu=ecu_id;
  if found and t<=old_lamp.recorded_ms then return new;end if;
  if lamp and not coalesce(old_lamp.active,false) then category_name:='connect_fault';priority_name:='urgent';message:='Red stop lamp reported on CAN '||ch||', ECU '||ecu_id||'. Check machine safely; lamp is ECU-level, not a specific fault severity.';end if;
  insert into public.connect_stop_lamp_state values(new.device_id,ch,ecu_id,t,lamp) on conflict(device_id,channel,ecu) do update set recorded_ms=excluded.recorded_ms,active=excluded.active;
 end if;
 if category_name is not null then
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority) values(d.company_id,d.branch_id,category_name,md5('live:'||new.device_id::text||':'||new.boot_id||':'||new.sequence)::uuid,coalesce(d.make,'Machine')||' '||coalesce(d.model,'')||case when category_name='connect_geofence' then ' — boundary crossing' else ' — red stop lamp' end,message,priority_name) on conflict(company_id,category,source_id) do nothing returning id into notice_id;
 if notice_id is not null then insert into public.connect_notification_links values(notice_id,d.company_id,d.machine_id);end if;
 end if;
 return new;
end;$$;
revoke all on function public.agricore_connect_live_events() from public,anon,authenticated;
grant execute on function public.agricore_connect_live_events() to service_role;
create trigger connect_live_events after insert on public.connect_records for each row execute function public.agricore_connect_live_events();
create or replace function public.agricore_connect_scan_service() returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 with candidates as (
 select s.*,m.branch_id from public.connect_service_status s join public.machines m on m.id=s.machine_id and m.company_id=s.company_id join public.connect_devices d on d.machine_id=m.id and d.company_id=m.company_id
 left join lateral (select engine_hours,recorded_at,networks from public.connect_latest where device_id=d.id) l on true
 where s.company_id='18c78907-3f06-4b15-8151-921a31a157f6'::uuid and d.enabled and d.alerts_enabled and not d.is_simulated and d.commissioned_at is not null and (s.service_status in ('due','overdue') or (l.recorded_at between now()-interval '24 hours' and now() and l.recorded_at>=d.commissioned_at and l.engine_hours>=s.current_hours and l.engine_hours>=s.next_service_hours and jsonb_array_length(l.networks)>0 and not exists(select 1 from jsonb_array_elements(l.networks) n where n->>'state'='simulated')))
 ), inserted as (
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority)
 select company_id,branch_id,'connect_service',md5(assignment_id::text||':'||coalesce(next_service_hours::text,'')||':'||coalesce(next_service_date::text,''))::uuid,coalesce(make,'Machine')||' '||coalesce(model,'')||' — service due',service_name||': due according to service programme or recent reported engine hours. Confirm hours before scheduling.','normal' from candidates
 on conflict(company_id,category,source_id) do nothing returning id,company_id,source_id
 ) insert into public.connect_notification_links(event_id,company_id,machine_id)
 select i.id,i.company_id,c.machine_id from inserted i join candidates c on i.source_id=md5(c.assignment_id::text||':'||coalesce(c.next_service_hours::text,'')||':'||coalesce(c.next_service_date::text,''))::uuid;
 get diagnostics n=row_count;return n;
end;$$;
revoke all on function public.agricore_connect_scan_service() from public,anon,authenticated;
grant execute on function public.agricore_connect_scan_service() to service_role;
commit;
