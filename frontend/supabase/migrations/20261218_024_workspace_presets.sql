begin;
alter table public.company_settings
  add column if not exists workspace_preset text not null default 'custom';
alter table public.company_settings
  drop constraint if exists company_settings_workspace_preset_check;
alter table public.company_settings
  add constraint company_settings_workspace_preset_check
  check (workspace_preset in ('custom','industrial-pro','classic-light','midnight','field-green','graphite','executive'));
commit;
