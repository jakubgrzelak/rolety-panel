-- Jakub (22.12.2026): na ofercie wyróżniona gwarancja (silniki elektryczne 5 lat, montaż 2 lata), zmieniana w Ustawieniach.
-- Lista: nazwa, lata, kiedy ('naped' = gdy w ofercie jest napęd, 'montaz' = gdy jest montaż, 'zawsze').
-- Oferta zapamiętuje gwarancje przy przeliczeniu (offers.wyliczenie -> gwarancje), więc późniejsza zmiana ustawień nie rusza ofert zatwierdzonych.
alter table settings add column gwarancje jsonb not null
  default '[{"nazwa": "silniki elektryczne", "lata": 5, "kiedy": "naped"}, {"nazwa": "montaż", "lata": 2, "kiedy": "montaz"}]';
