import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liczbaZ } from './ustawienia-bota.ts';

test('liczba z wypowiedzi', () => {
  for (const [t, n] of [['25%', 25], ['25,5', 25.5], ['1 520,50 zł', 1520.5], ['30 dni', 30], ['2500', 2500], ['', null], ['dużo', null]] as const) assert.equal(liczbaZ(t), n, t);
});
