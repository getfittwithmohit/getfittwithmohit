-- Undo supabase/weekly_reports.sql. Removes only the send log; no client data.
drop table if exists public.weekly_report_sends;
