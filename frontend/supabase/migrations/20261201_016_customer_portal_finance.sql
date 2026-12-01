begin;
create table if not exists public.customer_portal_quote_responses (
 id uuid primary key default gen_random_uuid(), company_id uuid not null, customer_id uuid not null,
 quote_id uuid not null, member_id uuid not null, user_id uuid not null, email text not null,
 decision text not null check(decision in ('accepted','rejected')), revision integer not null,
 quoted_total numeric, responded_at timestamptz not null default now()
);
alter table public.customer_portal_quote_responses enable row level security;
revoke all on public.customer_portal_quote_responses from public,anon,authenticated;
grant select,insert on public.customer_portal_quote_responses to service_role;
alter table public.agricore_notification_events drop constraint if exists agricore_notification_events_category_check;
alter table public.agricore_notification_events add constraint agricore_notification_events_category_check check(category in ('website_enquiry','breakdown','daily_check','hours','quote_response'));
create or replace function public.portal_respond_quote_016(p_member uuid,p_user uuid,p_email text,p_quote uuid,p_decision text,p_updated timestamptz,p_revision integer)
returns void language plpgsql security invoker set search_path=public as $$
declare m public.customer_portal_members%rowtype; q public.quotes%rowtype; response_id uuid;
begin
 if p_decision not in ('accepted','rejected') or p_decision is null then raise exception 'Invalid decision'; end if;
 select * into m from public.customer_portal_members where id=p_member and user_id=p_user and email=p_email and enabled=true for share;
 if not found then raise exception 'Access denied'; end if;
 perform 1 from public.customer_portal_settings where company_id=m.company_id and enabled=true for share;
 if not found then raise exception 'Access denied'; end if;
 perform 1 from public.companies where id=m.company_id and is_active=true for share;
 if not found then raise exception 'Access denied'; end if;
 perform 1 from public.customers where id=m.customer_id and company_id=m.company_id for share;
 if not found then raise exception 'Access denied'; end if;
 select * into q from public.quotes where id=p_quote and company_id=m.company_id and customer_id=m.customer_id for update;
 if not found then raise exception 'Quote unavailable'; end if;
 if q.status not in ('sent','viewed') or q.updated_at is distinct from p_updated or q.revision_number is distinct from p_revision or (q.expiry_date is not null and q.expiry_date < current_date) then raise exception 'Quote changed or expired'; end if;
 if p_decision='accepted' then
  update public.quotes set status='accepted',accepted_at=now(),updated_at=now() where id=q.id and company_id=m.company_id;
 else
  update public.quotes set status='rejected',rejected_at=now(),updated_at=now() where id=q.id and company_id=m.company_id;
 end if;
 insert into public.customer_portal_quote_responses(company_id,customer_id,quote_id,member_id,user_id,email,decision,revision,quoted_total) values(m.company_id,m.customer_id,q.id,m.id,p_user,p_email,p_decision,p_revision,q.total) returning id into response_id;
 insert into public.agricore_notification_events(company_id,category,source_id,title,detail) values(m.company_id,'quote_response',response_id,'Customer quotation response',coalesce(q.quote_number,'Quotation')||' — '||p_decision);
end; $$;
revoke all on function public.portal_respond_quote_016(uuid,uuid,text,uuid,text,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.portal_respond_quote_016(uuid,uuid,text,uuid,text,timestamptz,integer) to service_role;
commit;
