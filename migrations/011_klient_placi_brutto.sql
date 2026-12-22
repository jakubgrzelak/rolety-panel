-- Jakub (22.12.2026): klient płaci cenę brutto z cennika Kallipso + narzut 30% (123 zł → 159,90 zł), bez względu na VAT oferty.
-- ceny_z_vat zostaje przy stawce dostawcy (23%), bo z niej liczy się nasz koszt zakupu i marża.
alter table price_lists add column klient_brutto boolean not null default false;
update price_lists set klient_brutto = true, ceny_z_vat = 23 where supplier = 'Kallipso';
