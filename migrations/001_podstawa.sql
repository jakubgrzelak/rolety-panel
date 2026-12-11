-- Podstawa aplikacji: firmy (wiele w jednej bazie), konta, sesje, linki do hasła, ustawienia, dziennik zmian, zadania, zgłoszenia.
-- Zasady: każda tabela z danymi firmy ma org_id; czasy jako timestamptz; sekrety tylko jako skróty sha256.

create extension if not exists pgcrypto;

create table organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table users (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  email          text not null unique,
  name           text not null default '',
  password_hash  text not null,
  role           text not null default 'pracownik' check (role in ('wlasciciel', 'pracownik')),
  last_login_at  timestamptz,
  created_at     timestamptz not null default now()
);

create table sessions (
  id          text primary key,              -- sha256 tokenu z ciasteczka (sam token nie trafia do bazy)
  user_id     uuid not null references users(id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

-- Jednorazowe linki do ustawienia hasła: nowa osoba sama wybiera hasło, nikt go nie zna ani nie przesyła.
create table password_links (
  token_hash  text primary key,
  user_id     uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create index password_links_user on password_links (user_id);

create table settings (
  org_id       uuid primary key references organizations(id) on delete cascade,
  firm_name    text not null default '',
  address      text not null default '',
  test_mode    boolean not null default true,   -- na start: nic nie wychodzi do klientów
  ai_enabled   boolean not null default true
);

create table audit_log (
  id       bigserial primary key,
  org_id   uuid not null references organizations(id) on delete cascade,
  at       timestamptz not null default now(),
  actor    text not null,                       -- e-mail, „telegram:Imię”, system, claude
  action   text not null,
  details  jsonb
);
create index audit_org_time on audit_log (org_id, at desc);

-- Zadania: lista dnia (day bez starts_at), blok w kalendarzu (starts_at), zadania automatyczne (auto_key = reguła, samo-zamykanie).
create table tasks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  title         text not null,
  note          text not null default '',
  day           date not null,
  starts_at     timestamptz,
  duration_min  int,
  assignee_id   uuid references users(id) on delete set null,
  auto_key      text,                          -- np. 'pomiar-bez-wyceny:<id>'; null = zadanie ręczne
  source        text not null default 'panel' check (source in ('panel', 'telegram', 'regula', 'ai')),
  done_at       timestamptz,
  done_by       text,
  dismissed_at  timestamptz,
  created_by    text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index tasks_day on tasks (org_id, day);
create unique index tasks_auto on tasks (org_id, auto_key) where auto_key is not null;

-- Zgłoszenia (dzwoneczek): coś wymaga uwagi biura. „Widziane” wspólne dla firmy.
create table alerts (
  id          bigserial primary key,
  org_id      uuid not null references organizations(id) on delete cascade,
  kind        text not null,                   -- dowolny rodzaj, np. 'propozycja', 'blad_bota'
  key         text not null,                   -- klucz unikalności: to samo zgłoszenie nie powstaje dwa razy
  title       text not null,
  info        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  seen_by     text,
  unique (org_id, key)
);
create index alerts_open on alerts (org_id, created_at desc) where seen_at is null;
