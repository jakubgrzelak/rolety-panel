-- Jakub (22.12.2026): moskitiery i żaluzje poziome zawsze 23% VAT, rolety zewnętrzne 8% dla osób fizycznych i 23% dla firm.
-- Stawka zależy więc od cennika (produktu) i od klienta, a nie od całej oferty.

-- Stawka VAT dla klienta według cennika. null = stawka wybrana na ofercie (offers.vat_pct), jak dotąd.
alter table price_lists add column vat_osoba numeric(4,1);
alter table price_lists add column vat_firma numeric(4,1);
update price_lists set vat_osoba = 23, vat_firma = 23 where supplier = 'Kallipso';
update price_lists set vat_osoba = 8, vat_firma = 23 where supplier = 'Cennik własny' and name like 'Rolety zewnętrzne%';

-- Klient firmowy (false = osoba prywatna). Na ofercie to samo w offers.klient -> firma.
alter table clients add column firma boolean not null default false;
