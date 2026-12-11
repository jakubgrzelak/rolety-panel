-- Etap 1 firmy roletowej: klienci, zlecenia, cenniki (schemat pod import z PDF), oferty.
-- Zasady jak wcześniej: org_id w każdej tabeli, RLS włączony bez polityk (na końcu pliku), zmiany przez lib/*.ts z audit().

-- ---------- klienci ----------
create table clients (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  phone       text not null default '',
  phone_norm  text not null default '',            -- same cyfry, ostatnie 9 (szukanie po numerze)
  email       text not null default '',
  address     text not null default '',
  note        text not null default '',
  created_by  text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index clients_org on clients (org_id, name);
create index clients_phone on clients (org_id, phone_norm) where phone_norm <> '';

-- ---------- zlecenia ----------
-- Etapy: zapytanie → pomiar → wycena → zaakceptowana → material_zamowiony → produkcja → gotowe_do_montazu → zamontowane (albo anulowane).
create table orders (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organizations(id) on delete cascade,
  nr                int not null,                   -- numer w firmie, rośnie od 1
  client_id         uuid references clients(id) on delete set null,
  title             text not null default '',
  address           text not null default '',
  stage             text not null default 'zapytanie' check (stage in
                    ('zapytanie','pomiar','wycena','zaakceptowana','material_zamowiony','produkcja','gotowe_do_montazu','zamontowane','anulowane')),
  stage_changed_at  timestamptz not null default now(),
  note              text not null default '',
  created_by        text not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, nr)
);
create index orders_stage on orders (org_id, stage);
create index orders_client on orders (org_id, client_id);

-- ---------- cenniki ----------
-- Cennik dostawcy (wersja). Ceny w cenniku są katalogowe NETTO. Cena dla klienta = katalogowa × (1 + narzut_pct/100).
-- rabat_pct = nasz rabat u dostawcy (tylko do podglądu marży w panelu, klient go nie widzi).
create table price_lists (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  supplier     text not null,
  name         text not null,
  valid_from   date,
  narzut_pct   numeric(6,2) not null default 0,
  rabat_pct    numeric(6,2) not null default 0,
  active       boolean not null default true,
  source       text not null default 'reczny' check (source in ('reczny','pdf','przyklad')),
  source_file  uuid references files(id) on delete set null,
  created_by   text not null,
  created_at   timestamptz not null default now()
);

-- Produkt (system) z cennika, np. „Roleta dzień-noc w kasecie”. kod = krótki, stały (po nim AI i oferty wskazują produkt).
-- tryb: 'siatka' (tabela szer. × wys.) albo 'm2' (cena za m², z minimalną powierzchnią).
create table products (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  price_list_id uuid not null references price_lists(id) on delete cascade,
  code         text not null,
  name         text not null,
  category     text not null default '',           -- np. roleta materiałowa, dzień-noc, plisa, żaluzja, moskitiera
  tryb         text not null default 'siatka' check (tryb in ('siatka','m2')),
  min_m2       numeric(6,2),                         -- tylko tryb m2
  min_w        int, max_w int, min_h int, max_h int, -- zakres wymiarów w cm (null = bez limitu)
  notes        text not null default '',
  sort         int not null default 0,
  unique (price_list_id, code)
);

-- Tkaniny / kolory: przypisanie do grupy cenowej. Produkt bez grup ma w siatce grupę ''.
create table fabrics (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  price_list_id uuid not null references price_lists(id) on delete cascade,
  code          text not null,
  name          text not null,
  grupa         text not null,
  products      text[] not null default '{}',        -- kody produktów, w których jest dostępna ('{}' = we wszystkich)
  unique (price_list_id, code)
);

-- Siatka cen: najmniejszy próg szerokości ≥ wymiar i najmniejszy próg wysokości ≥ wymiar.
-- W trybie m2 jeden wiersz na grupę z szer_do = wys_do = 0 i ceną za m².
-- cena_reczna wygrywa z ceną z cennika (ręczna korekta, przetrwa ponowny import).
create table price_cells (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  product_id   uuid not null references products(id) on delete cascade,
  grupa        text not null default '',
  szer_do      int not null,
  wys_do       int not null,
  cena         numeric(10,2),
  cena_reczna  numeric(10,2),
  zrodlo       text not null default 'cennik' check (zrodlo in ('cennik','ai','reczny')),
  pewnosc      text,                                 -- przy imporcie AI: null / 'niepewne'
  updated_by   text,
  updated_at   timestamptz not null default now(),
  unique (product_id, grupa, szer_do, wys_do)
);

-- Dopłaty i usługi: do produktu (product_id) albo całego cennika, albo usługi firmy (price_list_id null, np. montaż, pomiar).
-- rodzaj: za_szt (zł za sztukę), procent (% od ceny bazowej), za_m2 (zł za m²), za_mb (zł za metr szerokości).
create table extras (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  price_list_id uuid references price_lists(id) on delete cascade,
  product_id    uuid references products(id) on delete cascade,
  code          text not null,
  name          text not null,
  rodzaj        text not null check (rodzaj in ('za_szt','procent','za_m2','za_mb')),
  wartosc       numeric(10,2),
  wartosc_reczna numeric(10,2),
  usluga        boolean not null default false,      -- true = usługa firmy (montaż, pomiar, dojazd), bez narzutu
  sort          int not null default 0
);
create unique index extras_code on extras (org_id, coalesce(price_list_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

-- ---------- oferty ----------
-- Szkic z Telegrama zbiera kolejne wiadomości (głosówki, zdjęcia, tekst) pod jedną ofertę, aż wszystko będzie jasne.
-- pozycje: [{pomieszczenie, produkt, tkanina, szer_cm, wys_cm, ilosc, dodatki[], uwagi, cena_reczna}]
-- wyliczenie: wynik lib/wycena.ts (ceny, sumy, braki) z chwili ostatniej zmiany.
create table offers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  nr            int,                                  -- nadawany przy zatwierdzeniu
  status        text not null default 'szkic' check (status in ('szkic','gotowa','wyslana','przyjeta','odrzucona','anulowana')),
  order_id      uuid references orders(id) on delete set null,
  client_id     uuid references clients(id) on delete set null,
  klient        jsonb not null default '{}',          -- dane z rozmowy, zanim powstanie klient: {imie_nazwisko, telefon, adres}
  pozycje       jsonb not null default '[]',
  montaz        boolean,                              -- null = nie wiadomo
  rabat_pct     numeric(5,2) not null default 0,
  vat_pct       numeric(4,1) not null default 8,
  uwagi         text not null default '',
  wyliczenie    jsonb not null default '{}',
  pytanie       text,                                 -- ostatnie pytanie bota (czego brakuje)
  rozmowa       jsonb not null default '[]',          -- [{kto:'szef'|'bot', rodzaj, tekst, at}]
  photo_ids     uuid[] not null default '{}',
  chat_id       bigint,                               -- szkic prowadzony w tej rozmowie Telegram
  tg_message_id bigint,                               -- wiadomość z podsumowaniem i przyciskami
  user_id       uuid references users(id) on delete set null,
  created_by    text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  approved_by   text,
  approved_at   timestamptz,
  status_at     timestamptz not null default now()
);
create unique index offers_nr on offers (org_id, nr) where nr is not null;
create unique index offers_open_chat on offers (chat_id) where status = 'szkic' and chat_id is not null;
create index offers_org on offers (org_id, updated_at desc);
create index offers_order on offers (org_id, order_id);

alter table settings add column vat_pct numeric(4,1) not null default 8;
alter table settings add column oferta_wazna_dni int not null default 14;
alter table settings add column oferta_stopka text not null default '';
alter table settings add column phone text not null default '';

alter table clients enable row level security;
alter table orders enable row level security;
alter table price_lists enable row level security;
alter table products enable row level security;
alter table fabrics enable row level security;
alter table price_cells enable row level security;
alter table extras enable row level security;
alter table offers enable row level security;
