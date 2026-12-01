begin;
create table public.customer_service_requests (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id), customer_id uuid not null references public.customers(id), machine_id uuid not null references public.machines(id), member_id uuid not null references public.customer_portal_members(id), branch_id uuid,
 kind text not null check(kind in ('breakdown','service','repair')), priority text not null check(priority in ('normal','high','urgent')), description text not null check(length(description) between 1 and 4000), hours numeric check(hours>=0 and hours<=1000000), preferred_date date, appointment_date date, status text not null default 'submitted' check(status in ('submitted','approved','declined','converted')), job_id uuid unique references public.jobs(id), photo_path text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), reviewed_by uuid
);
alter table public.customer_service_requests enable row level security;
revoke all on public.customer_service_requests from public,anon,authenticated;
grant select,insert,update on public.customer_service_requests to service_role;
create index on public.customer_service_requests(company_id,customer_id,created_at desc);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('customer-request-photos','customer-request-photos',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
alter table public.agricore_notification_events drop constraint if exists agricore_notification_events_category_check;
alter table public.agricore_notification_events add constraint agricore_notification_events_category_check check(category in ('website_enquiry','breakdown','daily_check','hours','quote_response','customer_request'));
create function public.portal_request_notify_018() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 insert into public.agricore_notification_events(company_id,branch_id,category,source_id,title,detail) values(new.company_id,new.branch_id,'customer_request',new.id,'New customer service request','A customer has submitted a '||new.kind||' request.'); return new; end; $$;
create trigger customer_request_notify after insert on public.customer_service_requests for each row execute function public.portal_request_notify_018();
create function public.portal_convert_request_018(p_id uuid,p_company uuid,p_user uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare r public.customer_service_requests%rowtype; m public.machines%rowtype; j uuid;
begin
 select * into r from public.customer_service_requests where id=p_id and company_id=p_company for update;
 if not found then raise exception 'Request unavailable'; end if;
 if r.job_id is not null then return r.job_id; end if;
 if r.status <> 'approved' then raise exception 'Approve request first'; end if;
 select * into m from public.machines where id=r.machine_id and company_id=p_company and customer_id=r.customer_id for share;
 if not found then raise exception 'Machine unavailable'; end if;
 insert into public.jobs(company_id,branch_id,customer_id,machine_id,engineer_name,priority,status,fault_reported,machine_hours) values(p_company,m.branch_id,r.customer_id,m.id,null,r.priority,'open',left(r.kind||': '||r.description||coalesce(E'\nRequested appointment: '||r.appointment_date::text,''),5000),r.hours) returning id into j;
 update public.customer_service_requests set job_id=j,status='converted',updated_at=now(),reviewed_by=p_user where id=r.id;
 return j;
end; $$;
revoke all on function public.portal_convert_request_018(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.portal_convert_request_018(uuid,uuid,uuid) to service_role;
commit;
