-- Supabase udostępnia schemat public przez Data API (klucz anon). Włączamy RLS bez polityk:
-- przez Data API nie da się odczytać ani zmienić żadnej tabeli. Aplikacja łączy się jako właściciel tabel, więc RLS jej nie dotyczy.
-- Przy każdej nowej tabeli dopisz ją tutaj w nowej migracji (albo dodaj „alter table … enable row level security” w jej migracji).
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
