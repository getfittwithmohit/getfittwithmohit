-- 7-parameter assessment: adds Stamina, Speed and Agility to `assessments`.
-- Additive only: new nullable columns, nothing existing is changed.
-- Safe to run more than once. Rollback: assessments_seven_parameters_rollback.sql

alter table public.assessments
  add column if not exists stamina_result numeric,
  add column if not exists speed_result   numeric,
  add column if not exists agility_result numeric,
  add column if not exists stamina_effort text,
  add column if not exists speed_effort   text,
  add column if not exists agility_effort text,
  add column if not exists stamina_pain   text,
  add column if not exists speed_pain     text,
  add column if not exists agility_pain   text;

-- Fast "latest assessment for this client" lookups (Today's due card)
create index if not exists assessments_client_assessed_idx
  on public.assessments (client_id, assessed_at desc);
