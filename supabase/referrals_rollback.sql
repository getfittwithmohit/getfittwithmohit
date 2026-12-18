-- Undo supabase/referrals.sql. Deletes all referral asks and referred leads.
drop table if exists public.referral_leads;
drop table if exists public.referral_asks;
