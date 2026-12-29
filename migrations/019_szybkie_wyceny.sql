-- Szybka wycena: ktoś pyta tylko o cenę i nie podaje danych. Bez klienta, zlecenia i przypomnień; znika po 30 dniach (app/api/cron).
create table szybkie_wyceny (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  chat_id        bigint,                              -- rozmowa z botem, w której powstała
  user_id        uuid references users(id) on delete set null,
  stan           jsonb not null,                      -- pozycje i warunki (lib/szybka.ts: StanSzybkiej)
  opis           jsonb not null default '[]',         -- pozycje po ludzku: [{tytul, szczegoly}]
  brutto         numeric(12,2),                       -- null = jeszcze bez ceny, bot o coś dopytuje
  pytanie        text,
  tg_message_id  bigint,
  offer_id       uuid references offers(id) on delete set null,   -- zrobiono z niej ofertę: znika z listy
  wyceniona_at   timestamptz not null default now(),
  ruszona_at     timestamptz not null default now()   -- ostatnio pokazana lub zmieniona w rozmowie
);
create index szybkie_wyceny_org on szybkie_wyceny (org_id, wyceniona_at desc);
create index szybkie_wyceny_czat on szybkie_wyceny (chat_id, ruszona_at desc);
alter table szybkie_wyceny enable row level security;
