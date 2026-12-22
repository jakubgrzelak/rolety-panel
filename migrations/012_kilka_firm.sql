-- Jedna osoba w kilku firmach: jedno logowanie, w panelu przełącznik firmy.
-- W każdej firmie osoba ma osobny wiersz w users (własna rola, zadania, oferty). Wiersze dodatkowe wskazują konto główne przez konto_id;
-- loguje się i zmienia hasło tylko konto główne, wiersz dodatkowy nie ma hasła.
alter table users add column konto_id uuid references users(id) on delete cascade;
alter table users drop constraint users_email_key;
create unique index users_email_glowne on users (email) where konto_id is null;
create unique index users_email_firma on users (org_id, email);
create index users_konto on users (konto_id) where konto_id is not null;
