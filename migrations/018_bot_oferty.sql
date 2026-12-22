-- Sławek obsługuje wszystko przez bota: rabat w złotych, cena „na gotowo”, VAT i ważność zmieniane w jednej ofercie.
alter table offers add column rabat_zl numeric(10,2) not null default 0;   -- rabat kwotowy brutto, po rabacie procentowym
alter table offers add column cena_koncowa numeric(10,2);                 -- „zrób za 3000”: czeka na pełną wycenę, potem zamienia się w rabat_zl
alter table offers add column vat_reczny numeric(4,1);                    -- VAT całej oferty podany wprost; null = według produktu i klienta
alter table offers add column wazna_dni int;                              -- null = z ustawień firmy; przy zatwierdzeniu zapisujemy na stałe
-- zatwierdzone oferty zachowują swoją datę ważności także po zmianie ustawień firmy
update offers o set wazna_dni = s.oferta_wazna_dni from settings s where s.org_id = o.org_id and o.approved_at is not null;
