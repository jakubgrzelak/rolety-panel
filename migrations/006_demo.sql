-- Kolejka wiadomości na czat (bot obsługuje jedną wiadomość naraz) i firma demonstracyjna do pokazów
create table if not exists chat_locks (
  chat_id bigint primary key,
  until timestamptz not null
);
alter table chat_locks enable row level security;

-- firma demo: wskazuje firmę, dla której jest pokazem (null = zwykła firma). Dane demo można zresetować jednym przyciskiem.
alter table settings add column if not exists demo_dla uuid references organizations(id) on delete set null;
create unique index if not exists settings_demo_dla on settings (demo_dla) where demo_dla is not null;

-- Telegram przełączony na firmę demo pamięta, do kogo wrócić
alter table telegram_chats add column if not exists wraca_do uuid references users(id) on delete set null;
