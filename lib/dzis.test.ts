import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dniTemu, doZrobienia, dzienPlus, imie, wyjazdy, zadaniaBezPowtorek } from './dzis.ts';

const TERAZ = new Date('2026-12-29T09:00:00Z');   // 10:00 w Polsce
const zl = (o: object): any => ({ id: 'z1', nr: 1, title: '', stage: 'pomiar', stage_changed_at: '2026-12-26T09:00:00Z', created_at: '2026-12-20T09:00:00Z', client_name: 'Anna Nowak', client_phone: '601', oferty: null, pomiar_at: null, pomiar_user: null, montaz_at: null, montaz_user: null, ...o });
const of = (o: object): any => ({ id: 'o1', status: 'szkic', order_id: 'z1', klient: {}, pozycje: [{}], wyliczenie: { kompletna: true, brutto: 1940 }, pytanie: null, updated_at: '2026-12-29T07:00:00Z', status_at: '2026-12-25T09:00:00Z', ...o });
const lista = (zlecenia: any[], oferty: any[] = [], tasks: any[] = [], user = { id: 'ja', role: 'wlasciciel' }) => doZrobienia({ zlecenia, oferty, tasks, user } as any, TERAZ);

test('dzisiejszy pomiar zostaje w wyjazdach, gdy zlecenie ma już szkic albo zatwierdzoną ofertę', () => {
  const at = '2026-12-29T14:00:00Z';
  for (const z of [zl({ pomiar_at: at }), zl({ pomiar_at: at, oferty: [{ status: 'szkic' }] }), zl({ pomiar_at: at, stage: 'wycena', oferty: [{ status: 'gotowa' }] })]) {
    const w = wyjazdy([z], '2026-12-29', '2026-12-29', TERAZ);
    assert.equal(w.length, 1); assert.equal(w[0].stan, 'przed');
  }
  assert.equal(wyjazdy([zl({ pomiar_at: at, stage: 'anulowane' })], '2026-12-29', '2026-12-29', TERAZ).length, 0);
});

test('po pomiarze: bez oferty trafia do zrobienia, z ofertą jest odhaczony', () => {
  const at = '2026-12-29T07:00:00Z';
  assert.deepEqual(lista([zl({ pomiar_at: at })]).map(k => [k.rodzaj, k.tekst]), [['po-pomiarze', 'Pomiar był dziś o 08:00. Trzeba zrobić ofertę.']]);
  const z = zl({ pomiar_at: at, oferty: [{ status: 'szkic' }] });
  assert.deepEqual(lista([z], [of({})]).map(k => k.rodzaj), ['wyslij']);
  assert.equal(wyjazdy([z], '2026-12-29', '2026-12-29', TERAZ)[0].stan, 'zrobione');
});

test('wysłana oferta: przypomina tylko, dopóki zadanie reguły jest otwarte', () => {
  const o = of({ status: 'wyslana' }), t = { id: 't', auto_key: 'oferta-bez-odp:o1', done_at: null };
  const [k] = lista([zl({ stage: 'wycena', oferty: [{ status: 'wyslana' }] })], [o], [t]);
  assert.equal(k.rodzaj, 'odpowiedz'); assert.equal(k.zadanie, 't');
  assert.equal(k.tekst.replace(/[\u00a0\u202f]/g, ' '), 'Oferta 1 940 zł wysłana 4 dni temu. Brak odpowiedzi.');
  assert.equal(lista([zl({ stage: 'wycena', oferty: [{ status: 'wyslana' }] })], [o], [{ ...t, done_at: '2026-12-29' }]).length, 0);
});

test('szkic: policzony do wysłania, z pytaniem bota albo pusty do dokończenia, także bez zlecenia', () => {
  assert.equal(lista([], [of({ order_id: null, klient: { imie_nazwisko: 'Jan' } })])[0].kto, 'Jan');
  assert.equal(lista([], [of({ pytanie: 'Jaki kolor?', wyliczenie: { kompletna: false } })])[0].tekst, 'Bot pyta: Jaki kolor?');
  assert.equal(lista([], [of({ pozycje: [] })])[0].rodzaj, 'dokoncz');
});

test('montaż: brak terminu, zaległy, zamknięte zlecenia nie wracają', () => {
  assert.equal(lista([zl({ stage: 'gotowe_do_montazu' })])[0].rodzaj, 'umow-montaz');
  assert.equal(lista([zl({ stage: 'gotowe_do_montazu', montaz_at: '2026-12-28T09:00:00Z' })])[0].rodzaj, 'montaz-zalegly');
  assert.equal(lista([zl({ stage: 'zamontowane', montaz_at: '2026-12-28T09:00:00Z' })]).length, 0);
});

test('zadanie automatyczne znika z zadań tylko wtedy, gdy sprawa jest w „Do zrobienia”', () => {
  // pomiar innej osoby: właściciel nie ma go na liście, więc zadanie musi zostać
  const z = zl({ pomiar_at: '2026-12-20T09:00:00Z', pomiar_user: 'ktos' });
  const t: any[] = [{ id: 'a', auto_key: 'pomiar-bez-wyceny:z1', done_at: null }, { id: 'b', auto_key: null }];
  assert.deepEqual(zadaniaBezPowtorek(t, lista([z])).map(x => x.id), ['a', 'b']);
  assert.deepEqual(zadaniaBezPowtorek(t, lista([z], [], [], { id: 'ja', role: 'biuro' })).map(x => x.id), ['b']);
});

test('daty i imiona', () => {
  assert.equal(dniTemu('2026-12-28T23:30:00Z', TERAZ), 'dziś');   // 0:30 w Polsce
  assert.equal(dniTemu('2026-12-28T09:00:00Z', TERAZ), 'wczoraj');
  assert.equal(dzienPlus(7, TERAZ), '2027-01-05');
  assert.equal(imie('Marek (zakład)'), 'Marek'); assert.equal(imie(''), '');
});
