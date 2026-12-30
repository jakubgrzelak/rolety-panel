import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ile, pytanieUsun } from './usuwanie-tekst.ts';

const NIC = { zlecenia: 0, oferty: 0, pliki: 0, opisy: 0, zadania: 0, przyjete: 0 };
const kwota = (n: number) => `${n} zł`;

test('odmiana liczebników', () => {
  assert.deepEqual([1, 2, 5, 12, 22, 25].map(n => ile(n, ['oferta', 'oferty', 'ofert'])), ['1 oferta', '2 oferty', '5 ofert', '12 ofert', '22 oferty', '25 ofert']);
});
test('pytanie wymienia tylko to, co naprawdę zniknie', () => {
  assert.equal(pytanieUsun('klient', NIC, kwota), 'Tego nie da się cofnąć.');
  assert.equal(pytanieUsun('zlecenie', { ...NIC, oferty: 1 }, kwota), 'Razem z tym zniknie: 1 oferta.\nKlient zostanie na liście.\nTego nie da się cofnąć.');
  assert.equal(pytanieUsun('klient', { ...NIC, zlecenia: 2, oferty: 5, zadania: 1 }, kwota), 'Razem z tym znikną: 2 zlecenia, 5 ofert i 1 otwarte zadanie.\nTego nie da się cofnąć.');
});
test('przyjęta oferta dostaje ostrzeżenie z kwotą', () => {
  assert.match(pytanieUsun('zlecenie', { ...NIC, oferty: 1, przyjete: 4200 }, kwota), /przyjęta przez klienta \(4200 zł\)/);
});
