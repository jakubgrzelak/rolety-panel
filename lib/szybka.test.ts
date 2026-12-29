import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pasujaOkna, policzSzybka, type StanSzybkiej } from './szybka.ts';
import { tekstSzybkiej } from './szybka-bot.ts';
import type { Katalog, Pozycja } from './wycena.ts';

const d = JSON.parse(await readFile(new URL('./cenniki/rolety-zewnetrzne.json', import.meta.url), 'utf8')), r = d.produkty[0];
const K: Katalog = {
  produkty: [{ ...r, id: 'RZ', price_list_id: 'R', cennik: 'Własny', narzut_pct: 0, rabat_pct: 0, grupy: r.komorki.map((c: any) => c[0]), klient_brutto: true, vat_cennika: 0, montaz_pct: 20, ceny_sprzedazy: true, vat_osoba: 8, vat_firma: 23 }],
  tkaniny: d.tkaniny.map((t: any) => ({ ...t, price_list_id: 'R' })).reverse(),
  komorki: r.komorki.map(([grupa, szer_do, wys_do, cena]: any) => ({ product_id: 'RZ', grupa, szer_do, wys_do, cena, reczna: false })),
  dodatki: d.dodatki.map((e: any) => ({ ...e, product_id: 'RZ', price_list_id: 'R', usluga: false })),
};
const poz = (o: Partial<Pozycja> = {}): Pozycja => ({ pomieszczenie: null, produkt: 'RZ', tkanina: null, szer_cm: 120, wys_cm: 150, ilosc: 3, dodatki: ['naped-radio'], uwagi: null, ...o });
const stan = (pozycje: Pozycja[], o: Partial<StanSzybkiej> = {}): StanSzybkiej => ({ pozycje, montaz: null, firma: null, rabat_pct: 0, rabat_zl: 0, vat_reczny: null, ...o });
const bezSpacji = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ');

test('szybka wycena: cena bez pytania o klienta, kolor i montaż; drugi kolor obok', () => {
  const w = policzSzybka(K, stan([poz()]), 8);
  assert.equal(w.pytanie, null);
  assert.equal(w.wyliczenie.brutto, 4356);
  assert.deepEqual(w.inne, [{ nazwa: 'drewnopodobny', brutto: 4615.2 }]);
  assert.equal(w.stan.pozycje[0].tkanina, 'STANDARD');          // najtańszy, niezależnie od kolejności w cenniku
  const t = bezSpacji(tekstSzybkiej(w));
  assert.match(t, /Około 4 356 zł<\/b>\nbrutto, z montażem\n\n3× Roleta zewnętrzna 120×150 cm\nNapęd radiowy, kolor standardowy\nKolor drewnopodobny: 4 615 zł/);
  assert.match(t, /ostateczna cena po pomiarze/);
  assert.doesNotMatch(t, /marż/i);
});

test('szybka wycena: podany kolor zostaje, bez drugiej ceny; firma widzi netto i VAT 23%', () => {
  const w = policzSzybka(K, stan([poz({ tkanina: 'DREWNO' })], { firma: true }), 8);
  assert.equal(w.wyliczenie.brutto, 4615.2);
  assert.deepEqual(w.inne, []);
  assert.match(bezSpacji(tekstSzybkiej(w)), /netto 3 752 zł, VAT 23%/);
});

test('szybka wycena: brak napędu = jedno pytanie z przyciskami, brak wymiaru = pytanie o wymiar', () => {
  const w = policzSzybka(K, stan([poz({ dodatki: [] }), poz({ szer_cm: 200, dodatki: [] })]), 8);
  assert.equal(w.pytanie, 'Jaki napęd?');
  assert.deepEqual(w.napedy?.map(n => n.code), ['naped-klawisz', 'naped-radio', 'naped-aplikacja']);
  const bez = policzSzybka(K, stan([poz({ szer_cm: null, wys_cm: null })]), 8);
  assert.match(bez.pytanie!, /^Jakie wymiary/);
  assert.equal(bez.napedy, null);
});

test('szukanie wyceny po oknach', () => {
  const p = [poz(), poz({ szer_cm: 80, wys_cm: 120, ilosc: 1 })];
  const szuk = (o: object) => ({ produkt: null, szer_cm: null, wys_cm: null, ilosc: null, ...o });
  assert.ok(pasujaOkna([szuk({ szer_cm: 80, wys_cm: 120 }), szuk({ ilosc: 3 })], p));
  assert.ok(pasujaOkna([], p));
  assert.ok(!pasujaOkna([szuk({ szer_cm: 120, wys_cm: 150, ilosc: 2 })], p));
  assert.ok(!pasujaOkna([szuk({ szer_cm: 80 }), szuk({ szer_cm: 80 })], p));   // jedno okno nie pasuje dwa razy
});
