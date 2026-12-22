-- Własny cennik firmy (rolety zewnętrzne, Jakub 22.12.2026): końcowe ceny brutto dla klienta i montaż liczony procentem.

-- Montaż jako % ceny produktu razem z dodatkami (np. 20). null = montaż jak dotąd (kwota za sztukę albo w cenie).
alter table price_lists add column montaz_pct numeric(5,2);

-- Ceny w cenniku to nasze końcowe ceny brutto dla klienta, a nie ceny zakupu u dostawcy: nie znamy kosztu, więc nie liczymy marży.
alter table price_lists add column ceny_sprzedazy boolean not null default false;
