-- Rollback for assessments_seven_parameters.sql
-- WARNING: deletes any Stamina / Speed / Agility results saved since.

drop index if exists public.assessments_client_assessed_idx;

alter table public.assessments
  drop column if exists stamina_result,
  drop column if exists speed_result,
  drop column if exists agility_result,
  drop column if exists stamina_effort,
  drop column if exists speed_effort,
  drop column if exists agility_effort,
  drop column if exists stamina_pain,
  drop column if exists speed_pain,
  drop column if exists agility_pain;
