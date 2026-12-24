begin;
alter table public.agricore_notification_events drop constraint agricore_notification_events_category_check;
alter table public.agricore_notification_events add constraint agricore_notification_events_category_check check (category in ('website_enquiry','breakdown','daily_check','hours','quote_response','customer_request','connect_offline'));
create function public.agricore_connect_scan_offline() returns integer
language plpgsql security invoker set search_path = '' as $$
declare inserted integer;
begin
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail,priority)
 select d.company_id,m.branch_id,'connect_offline',
 md5(d.id::text || ':' || extract(epoch from h.received_at)::text)::uuid,
 'Connect health report overdue',
 coalesce(m.make,'Machine') || ' ' || coalesce(m.model,'') || ': no new device health report for at least 15 minutes. Check connectivity; this does not establish a machine fault.', 'normal'
 from public.connect_devices d
 join public.machines m on m.id=d.machine_id and m.company_id=d.company_id
 join public.connect_device_health h on h.device_id=d.id
 where d.company_id='18c78907-3f06-4b15-8151-921a31a157f6'::uuid
 and d.enabled and d.alerts_enabled and not d.is_simulated
 and d.commissioned_at is not null and h.received_at >= d.commissioned_at
 and h.received_at <= now()-interval '15 minutes'
 on conflict (company_id,category,source_id) do nothing;
 get diagnostics inserted = row_count;
 return inserted;
end; $$;
revoke all on function public.agricore_connect_scan_offline() from public, anon, authenticated;
grant execute on function public.agricore_connect_scan_offline() to service_role;
commit;
