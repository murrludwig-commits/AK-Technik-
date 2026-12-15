-- Täglicher Austritts-Job (02:15 UTC): setzt Mitglieder nach dem 31. Juli ihres
-- Abschlussjahres auf „ehemalig“, sofern der Owner nicht verlängert hat.
create extension if not exists pg_cron;
select cron.schedule('ak-mitgliedschaft-austritt', '15 2 * * *', $$select public.run_membership_expiry()$$);
