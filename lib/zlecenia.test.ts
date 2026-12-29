import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doZrobienia } from './dzis.ts';
import { krokZlecenia, pasuje, stanZlecenia, wFiltrze } from './zlecenia.ts';

const TERAZ = new Date('2026-12-29T09:00:00Z');   // 10:00 w Polsce
const zl = (o: object): any => ({ id: 'z1', nr: 7, title: 'Rolety', address: 'Łąkowa 3, Kraków', stage: 'pomiar', stage_changed_at: '2026-12-28T09:00:00Z', created_at: '2026-12-20T09:00:00Z', client_name: 'Anna Żółć', client_phone: '601 234 567', oferty: null, historia_ofert: [], pomiar_at: null, pomiar_user: null, montaz_at: null, montaz_user: null, ...o });
const of = (o: object): any => ({ id: 'o1', status: 'szkic', order_id: 'z1', klient: {}, pozycje: [{}], wyliczenie: { kompletna: true, brutto: 1940 }, pytanie: null, updated_at: '2026-12-29T07:00:00Z', status_at: '2026-12-25T09:00:00Z', ...o });
const stan = (z: any, oferty: any[] = [], role = 'wlasciciel') => { const d: any = { zlecenia: [z], oferty, tasks: [], user: { id: 'ja', role } }; const s = stanZlecenia(z, d, doZrobienia(d, TERAZ), TERAZ); return [s.tekst, s.czeka]; };

test('7 kroków: przyszły pomiar nie jest odhaczony, nawet gdy jest już szkic oferty', () => {
  assert.equal(krokZlecenia(zl({ stage: 'zapytanie' }), TERAZ), 1);
  assert.equal(krokZlecenia(zl({ pomiar_at: '2026-12-29T14:00:00Z', oferty: [{ status: 'szkic' }] }), TERAZ), 1);
  assert.equal(krokZlecenia(zl({ pomiar_at: '2026-12-28T14:00:00Z' }), TERAZ), 2);
  assert.equal(krokZlecenia(zl({ stage: 'wycena', oferty: [{ status: 'gotowa' }] }), TERAZ), 2);
  assert.equal(krokZlecenia(zl({ stage: 'wycena', oferty: [{ status: 'wyslana' }] }), TERAZ), 3);
  assert.deepEqual(['zaakceptowana', 'material_zamowiony', 'produkcja', 'gotowe_do_montazu', 'zamontowane'].map(stage => krokZlecenia(zl({ stage }), TERAZ)), [4, 5, 5, 6, 7]);
});

test('zdanie o zleceniu i „czeka na Ciebie” u szefa', () => {
  assert.deepEqual(stan(zl({ oferty: [{ status: 'szkic' }] }), [of({})]), ['Oferta do sprawdzenia', true]);
  assert.deepEqual(stan(zl({ stage: 'zaakceptowana' })), ['Zamów materiał', true]);
  assert.deepEqual(stan(zl({ pomiar_at: '2026-12-30T09:00:00Z' })), ['Pomiar jutro 10:00', false]);
  assert.deepEqual(stan(zl({ stage: 'produkcja' })), ['W produkcji od wczoraj', false]);
  assert.deepEqual(stan(zl({ stage: 'gotowe_do_montazu', montaz_at: '2026-12-29T12:00:00Z' })), ['Montaż dziś 13:00', false]);
});

test('sprawy, które wcześniej stały po cichu: pomiar bez terminu, odrzucona oferta, wycena bez oferty', () => {
  assert.deepEqual(stan(zl({})), ['Umów pomiar', true]);
  assert.deepEqual(stan(zl({ stage: 'wycena', oferty: [{ status: 'odrzucona' }], historia_ofert: [{ status: 'odrzucona', status_at: '2026-12-28T09:00:00Z' }] })), ['Klient zrezygnował', true]);
  assert.deepEqual(stan(zl({ stage: 'wycena' })), ['Zrób ofertę', true]);
});

test('zakład i monter widzą swoje sprawy', () => {
  assert.deepEqual(stan(zl({ stage: 'produkcja' }), [], 'zaklad'), ['W produkcji od wczoraj', true]);
  assert.deepEqual(stan(zl({ stage: 'zaakceptowana' }), [], 'zaklad'), ['Czeka na materiał', false]);
  assert.deepEqual(stan(zl({ stage: 'gotowe_do_montazu' }), [], 'monter'), ['Umów montaż', true]);
  assert.deepEqual(stan(zl({ stage: 'gotowe_do_montazu', montaz_user: 'inny' }), [], 'monter'), ['Gotowe do montażu', false]);
});

test('szukanie bez polskich znaków, po adresie i po kawałku telefonu', () => {
  const z = zl({});
  for (const q of ['zolc', 'lakowa', '234 567', 'anna kraków', '7', '']) assert.ok(pasuje(z, q), q);
  for (const q of ['nowak', '999', 'anna warszawa']) assert.ok(!pasuje(z, q), q);
});

test('filtry: każde otwarte zlecenie jest w dokładnie jednym', () => {
  for (const stage of ['zapytanie', 'pomiar', 'wycena', 'zaakceptowana', 'material_zamowiony', 'produkcja', 'gotowe_do_montazu'])
    assert.equal((['oferty', 'produkcja', 'montaz'] as const).filter(f => wFiltrze(zl({ stage }), f)).length, 1, stage);
  assert.ok(!wFiltrze(zl({ stage: 'zamontowane' }), 'wszystkie'));
});
