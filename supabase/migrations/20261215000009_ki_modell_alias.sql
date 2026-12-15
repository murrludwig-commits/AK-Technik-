-- gemini-2.5-flash ist veraltet; der Alias zeigt immer auf das aktuelle Flash-Modell.
alter table public.ai_settings alter column model set default 'gemini-flash-latest';
update public.ai_settings set model = 'gemini-flash-latest' where model = 'gemini-2.5-flash';
