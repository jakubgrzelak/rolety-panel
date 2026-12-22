// Opis cennika dla AI: krótki (każdy znak płacimy przy każdej nowej rozmowie), ale bez zgubionych dodatków i kolorów.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { katalogDlaAI } from './cennik.ts';
import type { Katalog } from './wycena.ts';

test('katalog dla AI: każdy dodatek i kolor przy swoich produktach, stały i zwięzły', async () => {
  const k: Katalog = { produkty: [], tkaniny: [], komorki: [], dodatki: [] };
  for (const plik of ['kallipso-moskitiery', 'kallipso-zaluzje', 'rolety-zewnetrzne']) {
    const d = JSON.parse(await readFile(new URL(`./cenniki/${plik}.json`, import.meta.url), 'utf8'));
    const l = { price_list_id: plik };
    k.produkty.push(...d.produkty.map((p: any) => ({ ...p, ...l, id: p.code, grupy: [...new Set(p.komorki.map((c: any) => c[0]))] })));
    k.tkaniny.push(...d.tkaniny.map((t: any) => ({ ...t, ...l })));
    k.dodatki.push(...d.dodatki.flatMap((e: any) => e.products.map((c: string) => ({ ...e, ...l, product_id: c, usluga: false }))));
  }
  const tekst = katalogDlaAI(k);
  const [czescProdukty, reszta] = tekst.split('\nDODATKI');
  const [czescDodatki, czescKolory] = reszta.split('\nTKANINY');
  // „- (A, B) x; y” → pary „A|x”, „A|y”…; opisy porównujemy po kodzie z nazwą
  const pary = (czesc: string) => new Set(czesc.split('\n').slice(1).flatMap(w => {
    const [, kody, opisy] = w.match(/^- \(([^)]*)\) (.*)$/)!;
    return kody.split(', ').flatMap(p => opisy.split('; ').map(o => `${p}|${o}`));
  }));
  assert.deepEqual(pary(czescDodatki), new Set(k.dodatki.map(d => `${d.product_id}|${d.code} = ${d.name}`)));
  assert.deepEqual(pary(czescKolory), new Set(k.tkaniny.flatMap(t => t.products.map(p => `${p}|${t.code}: ${t.name}`))));
  for (const p of k.produkty) assert.ok(czescProdukty.includes(`- ${p.code}: ${p.name} [`), p.code);
  assert.equal(katalogDlaAI(k), tekst);
  assert.ok(tekst.length < 23_000, `opis cennika urósł do ${tekst.length} znaków`);
});
