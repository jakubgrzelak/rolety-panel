import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSlownik } from './transkrypcja.ts';

const S = 'roleta dzień-noc, roleta w kasecie, wolnowisząca, plisa, żaluzja, moskitiera, prowadnice, żyłka, kaseta';
test('transkrypcja: rozpoznaje oddaną podpowiedź, nie rusza prawdziwych głosówek', () => {
  assert.equal(toSlownik(S, S), true);
  assert.equal(toSlownik('Wolnowisząca, plisa, żaluzja, moskitiera, prowadnice, żył.', S), true);
  for (const t of ['Przepraszam, nie plisy, tylko żaluzje.', 'Żaluzja, moskitiera, plisa.', 'Kowalski, salon, plisa, kuchnia, żaluzja, razem trzy sztuki', '']) assert.equal(toSlownik(t, S), false);
});
