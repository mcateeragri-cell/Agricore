begin;
alter table public.stock_items add column if not exists online_description text;
alter table public.stock_items add column if not exists online_compatibility text;
alter table public.stock_items add column if not exists online_image_url text;
alter table public.stock_items add column if not exists online_weight_kg numeric check (online_weight_kg > 0);
alter table public.stock_items add column if not exists online_length_cm numeric check (online_length_cm > 0);
alter table public.stock_items add column if not exists online_width_cm numeric check (online_width_cm > 0);
alter table public.stock_items add column if not exists online_height_cm numeric check (online_height_cm > 0);
commit;
