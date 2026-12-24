begin;
alter table public.agricore_notification_events drop constraint agricore_notification_events_category_check;
alter table public.agricore_notification_events add constraint agricore_notification_events_category_check check (category in ('website_enquiry','breakdown','daily_check','hours','quote_response','customer_request','connect_offline','connect_fault'));
create function public.agricore_connect_fault_notice() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare d record; p jsonb; recorded numeric; timing text;
begin
 if new.record_type <> 2 then return new; end if;
 p := new.payload;
 if p->>'event' is distinct from 'new' then return new; end if;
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
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority)
 values(d.company_id,d.branch_id,'connect_fault',md5(new.device_id::text||':'||new.boot_id||':'||new.sequence)::uuid,
 coalesce(d.make,'Machine')||' '||coalesce(d.model,'')||' — fault reported',
 'SPN '||(p->>'spn')||' / FMI '||(p->>'fmi')||' | CAN '||(p->>'can_channel')||' | ECU address '||(p->>'source_address')||'. '||timing,'normal')
 on conflict(company_id,category,source_id) do nothing;
 return new;
end; $$;
revoke all on function public.agricore_connect_fault_notice() from public, anon, authenticated;
grant execute on function public.agricore_connect_fault_notice() to service_role;
create trigger agricore_connect_fault_notice after insert on public.connect_records for each row execute function public.agricore_connect_fault_notice();
commit;
