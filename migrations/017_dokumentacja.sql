-- Dokumentacja zlecenia: wpisy ze zdjęciami, plikami PDF i opisem (głównie z bota, także z panelu).
create table order_docs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  order_id    uuid not null references orders(id) on delete cascade,
  opis        text not null default '',
  z_cenami    boolean not null default false,   -- są tu ceny: zakład i monter nie widzą wpisu
  source      text not null default 'telegram',
  created_by  text not null,
  created_at  timestamptz not null default now()
);
create index order_docs_order on order_docs (org_id, order_id, created_at);
alter table order_docs enable row level security;

-- Pliki wpisu: files.linked_type = 'dokumentacja', linked_id = order_docs.id. Zdjęcia z pomiaru zostają przy 'zlecenie'.
alter table files add column z_cenami boolean not null default false;
alter table files add column nazwa text not null default '';    -- nazwa pliku PDF
alter table files add column podpis text not null default '';   -- podpis z Telegrama (w albumie bywa przy innym zdjęciu niż pierwsze)
