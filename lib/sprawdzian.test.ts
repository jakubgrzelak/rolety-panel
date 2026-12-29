// Scenariusze sprawdzianu muszą pasować do cenników, które mamy: wzorcowa odpowiedź bota ma przejść bez braków w wycenie.
// Nie sprawdza samego AI (to robi sprawdzian w Ustawieniach).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { PRZYPADKI } from './sprawdzian.ts';
import type { Katalog } from './wycena.ts';

const katalog = async (): Promise<Katalog> => {
  const k: Katalog = { produkty: [], tkaniny: [], komorki: [], dodatki: [] };
  for (const plik of ['kallipso-moskitiery', 'kallipso-zaluzje', 'rolety-zewnetrzne']) {
    const d = JSON.parse(await readFile(new URL(`./cenniki/${plik}.json`, import.meta.url), 'utf8'));
    const l = { price_list_id: plik };
    k.produkty.push(...d.produkty.map((p: any) => ({ min_m2: null, ...p, ...l, id: p.code, cennik: plik, narzut_pct: d.narzut_pct ?? 0, rabat_pct: 0, montaz_pct: d.montaz_pct ?? null, grupy: [...new Set(p.komorki.map((c: any) => c[0]))] })));
    k.tkaniny.push(...d.tkaniny.map((t: any) => ({ ...t, ...l })));
    k.komorki.push(...d.produkty.flatMap((p: any) => p.komorki.map(([grupa, szer_do, wys_do, cena]: any) => ({ product_id: p.code, grupa, szer_do, wys_do, cena, reczna: false }))));
    k.dodatki.push(...d.dodatki.flatMap((e: any) => e.products.map((c: string) => ({ ...e, ...l, product_id: c, usluga: false }))));
  }
  return k;
};
const poz = (pomieszczenie: string, produkt: string, tkanina: string | null, szer_cm: number, wys_cm: number, ilosc = 1, dodatki: string[] = []) =>
  ({ pomieszczenie, produkt, tkanina, szer_cm, wys_cm, ilosc, dodatki, uwagi: null });
const KOWALSKI = { imie_nazwisko: 'Jan Kowalski', telefon: '600 100 200', adres: 'Lipowa 5, Kraków', firma: null };
const salon = poz('salon', 'RZ', 'STANDARD', 120, 150, 2, ['naped-klawisz']);
const kuchnia = poz('kuchnia', 'K-MOL', 'BIALY', 80, 120);

const WZORCE: Record<string, { klient: object; pozycje: ReturnType<typeof poz>[]; montaz: boolean | null }> = {
  'glos-2-pokoje': { klient: KOWALSKI, pozycje: [salon, kuchnia], montaz: true },
  'zdjecie-kartki': { klient: KOWALSKI, pozycje: [salon, kuchnia, poz('sypialnia', 'RZ', 'DREWNO', 100, 140, 1, ['naped-radio'])], montaz: true },
  mm: { klient: { imie_nazwisko: 'Nowak' }, pozycje: [poz('salon', 'K-MOL', 'BRAZ', 125, 160)], montaz: false },
  literowki: { klient: {}, pozycje: [salon, poz('kuchnia', 'K-ZA25', null, 80, 120)], montaz: null },
};

test('sprawdzian: wzorcowe odpowiedzi przechodzą na obecnych cennikach', async () => {
  const k = await katalog();
  const sprawdz = (id: string, oferta: object) => PRZYPADKI.find(p => p.id === id)!.sprawdz({ akcja: 'oferta', oferta: { rabat_pct: 0, ...oferta } } as any, k);
  for (const [id, wzor] of Object.entries(WZORCE)) assert.deepEqual(sprawdz(id, wzor), [], id);

  const suma = { ...poz('', 'RZ', 'DREWNO', 0, 0, 13, ['naped-radio']), szer_cm: null, wys_cm: null, razem_m2: 46, napedow: 16 };
  assert.deepEqual(sprawdz('same-sumy', { klient: {}, pozycje: [suma], montaz: null }), []);

  // i nadal łapią pomyłki
  const w = WZORCE['zdjecie-kartki'];
  const bezNapedu = { ...w, pozycje: w.pozycje.map(p => p.pomieszczenie === 'sypialnia' ? { ...p, dodatki: [] } : p) };
  assert.match(sprawdz('zdjecie-kartki', bezNapedu).join(), /brak napędu na pilota.*jaki napęd/);
  assert.match(sprawdz('literowki', { ...WZORCE.literowki, pozycje: [salon, kuchnia] }).join(), /to nie żaluzja/);
  assert.match(sprawdz('mm', { ...WZORCE.mm, pozycje: [poz('salon', 'plisa', null, 125, 160)] }).join(), /nie mam w cenniku/);
});

test('sprawdzian: zdjęcia scenariuszy są w obu folderach (dla AI i do podglądu w panelu)', async () => {
  const panel = await readFile(new URL('../app/ustawienia.tsx', import.meta.url), 'utf8');
  for (const { zdjecie } of PRZYPADKI) if (zdjecie) {
    for (const folder of ['assets', 'public']) await access(new URL(`../${folder}/sprawdzian/${zdjecie}`, import.meta.url));
    assert.ok(panel.includes(`/sprawdzian/${zdjecie}`));
  }
});
