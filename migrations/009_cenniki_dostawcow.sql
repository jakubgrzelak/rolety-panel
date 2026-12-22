-- Prawdziwe cenniki dostawców (Kallipso): ceny z VAT, dopłaty zależne od szerokości, obowiązkowy wybór napędu, produkty bez wymiarów.

-- VAT zawarty w cenach cennika (np. 23). null albo 0 = ceny netto. Do wyceny ceny są przeliczane na netto, w bazie zostają takie jak w PDF.
alter table price_lists add column ceny_z_vat numeric(4,1);

-- tryb 'szt': cena za sztukę bez wymiarów (piloty, zasilacze); jeden wiersz w price_cells na grupę z szer_do = wys_do = 0.
alter table products drop constraint products_tryb_check;
alter table products add constraint products_tryb_check check (tryb in ('siatka','m2','szt'));

-- Największa szerokość (cm), w jakiej dany kolor jest dostępny (null = bez limitu).
alter table fabrics add column max_w int;

-- rodzaj 'wg_szer': kwota z progów szerokości, progi = [[szer. do (cm), zł], …].
-- wybor: dokładnie taki dodatek trzeba wskazać (np. 'naped' w żaluzji elektrycznej), inaczej wycena dopytuje.
-- auto_od: dodatek dolicza się sam, gdy szerokość albo wysokość przekracza tyle cm.
alter table extras drop constraint extras_rodzaj_check;
alter table extras add constraint extras_rodzaj_check check (rodzaj in ('za_szt','procent','za_m2','za_mb','wg_szer'));
alter table extras add column progi jsonb;
alter table extras add column wybor text;
alter table extras add column auto_od int;

-- price_cells.pewnosc: null / 'niepewne' (podejrzenie błędu druku) / 'bez_gwarancji' (wymiar ponad limit gwarancji producenta).
