begin;
alter table public.stock_items add column if not exists online_enabled boolean not null default false;
alter table public.stock_items add column if not exists online_price numeric(12,2) check (online_price > 0);
commit;
