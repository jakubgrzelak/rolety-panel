import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ktoraGwarancja, liczbaZ } from './ustawienia-bota.ts';

test('liczba z wypowiedzi', () => {
  for (const [t, n] of [['25%', 25], ['25,5', 25.5], ['1 520,50 zł', 1520.5], ['30 dni', 30], ['2500', 2500], ['', null], ['dużo', null]] as const) assert.equal(liczbaZ(t), n, t);
});

test('gwarancja wskazana potocznie', () => {
  const lista = [{ nazwa: 'silniki elektryczne', lata: 5, kiedy: 'naped' as const }, { nazwa: 'montaż', lata: 2, kiedy: 'montaz' as const }];
  for (const [t, n] of [['silniki', 'silniki elektryczne'], ['na napędy', 'silniki elektryczne'], ['montażu', 'montaż'], ['montaż', 'montaż'], ['tkaniny', undefined], ['', undefined]] as const) assert.equal(ktoraGwarancja(lista, t)?.nazwa, n, t);
});
