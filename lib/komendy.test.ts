import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KOMENDA } from './komendy.ts';

test('komendy: cała wiadomość', () => {
  for (const t of ['anuluj', '/anuluj', 'Anuluj.', 'stop', 'anuluj ofertę', 'anuluj ten szkic']) assert.ok(KOMENDA.anuluj.test(t), t);
  for (const t of ['nowa', 'Nowa oferta', '/nowa']) assert.ok(KOMENDA.nowa.test(t), t);
  assert.ok(KOMENDA.oferta.test('oferta'));
});
test('komendy: zdanie zaczynające się tak samo to nie komenda', () => {
  for (const t of ['anuluj montaż u Mazura', 'anuluj ofertę Kowalskiego', 'stop, Kowalski dzwonił']) assert.ok(!KOMENDA.anuluj.test(t), t);
  assert.ok(!KOMENDA.nowa.test('nowa roleta Nowak'));
  assert.ok(!KOMENDA.oferta.test('oferta nr 5'));
});
