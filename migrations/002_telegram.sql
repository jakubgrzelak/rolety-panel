-- Bot Telegram: sterowanie głosówkami, tekstem i zdjęciami. Każda wiadomość → propozycja akcji → zatwierdzenie (Telegram albo panel).

-- Czaty połączone z kontem w aplikacji (parowanie kodem z panelu, bez wpisywania ID w .env).
create table telegram_chats (
  chat_id     bigint primary key,
  org_id      uuid not null references organizations(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  tg_name     text not null default '',
  created_at  timestamptz not null default now()
);

create table telegram_pair_codes (
  code_hash   text primary key,               -- sha256 6-cyfrowego kodu
  org_id      uuid not null references organizations(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  expires_at  timestamptz not null,
  used_at     timestamptz
);

-- Telegram ponawia webhook, gdy nie dostanie 200 na czas: każdą aktualizację przetwarzamy raz.
create table telegram_updates (
  update_id    bigint primary key,
  received_at  timestamptz not null default now()
);

-- Rozmowa: niedokończona notatka i pytanie bota (ważne 30 min), jak w asystencie pośrednika.
create table telegram_pending (
  chat_id     bigint primary key references telegram_chats(chat_id) on delete cascade,
  text        text not null,
  question    text not null,
  photo_ids   uuid[] not null default '{}',
  created_at  timestamptz not null default now()
);

-- Pliki (zdjęcia) w Supabase Storage. W bazie tylko ścieżka; podgląd przez krótko ważny podpisany link.
create table files (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  path         text not null unique,           -- <org_id>/<rrrr-mm>/<uuid>.jpg
  mime         text not null,
  bytes        int not null,
  source       text not null default 'telegram',
  tg_file_id   text,
  media_group  text,                           -- album zdjęć wysłany naraz
  linked_type  text,                           -- np. 'zlecenie', 'task' (uzupełnia akcja po zatwierdzeniu)
  linked_id    uuid,
  created_by   text not null,
  created_at   timestamptz not null default now()
);
create index files_link on files (org_id, linked_type, linked_id);
create index files_group on files (org_id, media_group) where media_group is not null;

-- Propozycje akcji od Claude, czekające na zatwierdzenie. Nic nie dzieje się w danych bez kliknięcia.
create table proposals (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  chat_id        bigint,
  user_id        uuid references users(id) on delete set null,
  input_kind     text not null check (input_kind in ('glos', 'tekst', 'zdjecie', 'panel')),
  input_text     text not null default '',     -- transkrypcja / tekst / podpis zdjęcia
  photo_ids      uuid[] not null default '{}',
  media_group    text,
  action         text not null,                 -- klucz z lib/akcje.ts
  data           jsonb not null,                -- dane akcji (po ewentualnej poprawce)
  summary        text not null,                 -- jedno zdanie dla człowieka
  status         text not null default 'czeka' check (status in ('czeka', 'zatwierdzona', 'odrzucona', 'blad')),
  error          text,
  result         jsonb,                         -- np. { id: '<utworzony rekord>' }
  tg_message_id  bigint,
  decided_by     text,
  decided_at     timestamptz,
  model          text,
  created_at     timestamptz not null default now()
);
create index proposals_open on proposals (org_id, created_at desc) where status = 'czeka';
create index proposals_group on proposals (org_id, media_group) where media_group is not null;

-- Notatki (akcja „notatka”): luźne informacje od szefa, ze zdjęciami. W projekcie docelowym zwykle przypięte do klienta/zlecenia.
create table notes (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  body        text not null,
  photo_ids   uuid[] not null default '{}',
  linked_type text,
  linked_id   uuid,
  created_by  text not null,
  created_at  timestamptz not null default now()
);
create index notes_org on notes (org_id, created_at desc);
