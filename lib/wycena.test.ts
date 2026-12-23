import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cenaZSiatki, dobierzGwarancje, ileLat, kodProduktu, montazWCenie, opisGwarancji, opisM2, opisM2Pozycji, opisMontazu, opisRabatu, opisRodzajow, podobneProdukty, policzOferte, policzPozycje, telNorm, type Gwarancja, type Katalog, type Pozycja } from './wycena.ts';

const K: Katalog = {
  produkty: [
    { id: 'p1', code: 'DNK', name: 'Dzień-noc w kasecie', category: 'dzień-noc', tryb: 'siatka', min_m2: null, min_w: 30, max_w: 160, min_h: 40, max_h: 220, price_list_id: 'L', cennik: 'Test', narzut_pct: 10, rabat_pct: 30, grupy: ['1', '2'] },
    { id: 'p2', code: 'MOS', name: 'Moskitiera', category: 'moskitiera', tryb: 'm2', min_m2: 1, min_w: null, max_w: null, min_h: null, max_h: null, price_list_id: 'L', cennik: 'Test', narzut_pct: 0, rabat_pct: 0, grupy: [''] },
  ],
  tkaniny: [{ code: 'DN-BI', name: 'Biały', grupa: '1', products: ['DNK'], price_list_id: 'L' }, { code: 'DN-BA', name: 'Bambus', grupa: '2', products: ['DNK'], price_list_id: 'L' }],
  komorki: [
    ...[60, 100].flatMap(s => [100, 150].flatMap(h => ['1', '2'].map(g => ({ product_id: 'p1', grupa: g, szer_do: s, wys_do: h, cena: s + h + (g === '2' ? 100 : 0), reczna: false })))),
    { product_id: 'p2', grupa: '', szer_do: 0, wys_do: 0, cena: 150, reczna: false },
  ],
  dodatki: [
    { code: 'silnik', name: 'Silnik', rodzaj: 'za_szt', wartosc: 400, product_id: 'p1', price_list_id: 'L', usluga: false },
    { code: 'kolor', name: 'Kolor', rodzaj: 'procent', wartosc: 10, product_id: null, price_list_id: 'L', usluga: false },
    { code: 'montaz', name: 'Montaż', rodzaj: 'za_szt', wartosc: 60, product_id: null, price_list_id: null, usluga: true },
  ],
};
const poz = (o: object) => ({ pomieszczenie: null, produkt: 'DNK', tkanina: 'DN-BI', szer_cm: 80, wys_cm: 120, ilosc: 1, dodatki: [], uwagi: null, ...o });

test('siatka: najbliższy próg w górę', () => {
  assert.equal(cenaZSiatki(K, K.produkty[0], '1', 80, 120)?.cena, 100 + 150);
  assert.equal(cenaZSiatki(K, K.produkty[0], '2', 60, 100)?.cena, 60 + 100 + 100);
  assert.equal(cenaZSiatki(K, K.produkty[0], '1', 101, 100), null);
});

test('m2 z minimalną powierzchnią', () => {
  assert.equal(cenaZSiatki(K, K.produkty[1], '', 50, 50)?.cena, 150);
  assert.equal(cenaZSiatki(K, K.produkty[1], '', 100, 200)?.cena, 300);
});

test('narzut, dodatki, ilość', () => {
  const w = policzPozycje(K, poz({ ilosc: 2, dodatki: ['silnik', 'kolor'] }), 1);
  // baza 250 → +10% = 275; silnik 400 → 440; kolor 10% z 250 = 25 → 27.5
  assert.equal(w.cena_bazowa, 275);
  assert.equal(w.cena_jedn, 275 + 440 + 27.5);
  assert.equal(w.razem, (275 + 440 + 27.5) * 2);
  assert.equal(w.koszt, Math.round((250 + 400 + 25) * 0.7 * 2 * 100) / 100);
});

test('braki: produkt, wymiary, tkanina, klient, montaż', () => {
  const w = policzOferte(K, { pozycje: [poz({ tkanina: null, wys_cm: null })], montaz: null, rabat_pct: 0, vat_pct: 8, klient: {} });
  assert.equal(w.kompletna, false);
  assert.match(w.braki[0], /Dla kogo/);
  assert.ok(w.braki.some(b => /wysokość/.test(b)));
  assert.ok(w.braki.some(b => /tkanina/.test(b)));
  assert.ok(w.braki.some(b => /montażem/.test(b)));
  const nieznany = policzPozycje(K, poz({ produkt: 'XYZ' }), 2);
  assert.match(nieznany.braki[0], /nie mam w cenniku/);
});

test('poza zakresem = do uzupełnienia, cena ręczna wygrywa', () => {
  const o = policzOferte(K, { pozycje: [poz({ szer_cm: 200 })], montaz: false, rabat_pct: 0, vat_pct: 8, klient: { imie_nazwisko: 'Jan' } });
  assert.equal(o.kompletna, true);
  assert.equal(o.do_uzupelnienia, 1);
  assert.equal(o.pozycje[0].razem, null);
  const r = policzOferte(K, { pozycje: [poz({ szer_cm: 200, cena_reczna: 999 })], montaz: false, rabat_pct: 0, vat_pct: 8, klient: { imie_nazwisko: 'Jan' } });
  assert.equal(r.pozycje[0].razem, 999);
  assert.equal(r.do_uzupelnienia, 0);
});

test('suma z montażem, rabatem i VAT', () => {
  const o = policzOferte(K, { pozycje: [poz({ ilosc: 2 }), poz({ produkt: 'MOS', tkanina: null, szer_cm: 100, wys_cm: 100 })], montaz: true, rabat_pct: 5, vat_pct: 8, klient: { telefon: '600100200' } });
  const przed = 275 * 2 + 150 + 60 * 3;
  assert.equal(o.netto_przed_rabatem, przed);
  assert.equal(o.rabat, Math.round(przed * 0.05 * 100) / 100);
  assert.equal(o.brutto, Math.round((o.netto + o.vat) * 100) / 100);
  assert.equal(o.montaz?.ilosc, 3);
});

test('telefon do szukania', () => {
  assert.equal(telNorm('+48 600-100-200'), '600100200');
});

// ---------- prawdziwe cenniki dostawcy ----------
const wczytaj = async (plik: string): Promise<Katalog> => {
  const d = JSON.parse(await (await import('node:fs/promises')).readFile(new URL(`./cenniki/${plik}.json`, import.meta.url), 'utf8'));
  const netto = (v: number | null) => v == null ? null : Math.round(v / 1.23 * 100) / 100;
  return {
    produkty: d.produkty.map((p: any) => ({ ...p, id: p.code, min_m2: null, price_list_id: 'K', cennik: 'Kallipso', narzut_pct: 30, rabat_pct: 0, grupy: [...new Set(p.komorki.map((c: any) => c[0]))] })),
    tkaniny: d.tkaniny.map((t: any) => ({ ...t, price_list_id: 'K' })),
    komorki: d.produkty.flatMap((p: any) => p.komorki.map(([grupa, szer_do, wys_do, cena, u]: any) => ({ product_id: p.code, grupa, szer_do, wys_do, cena: netto(cena), reczna: false, pewnosc: [null, 'niepewne', 'bez_gwarancji'][u ?? 0] }))),
    dodatki: d.dodatki.flatMap((e: any) => e.products.map((c: string) => ({ ...e, wartosc: e.rodzaj === 'procent' ? e.wartosc : netto(e.wartosc), progi: e.progi?.map(([a, b]: any) => [a, netto(b)]), product_id: c, price_list_id: 'K', usluga: false }))),
  };
};
const zN = (brutto: number) => Math.round(Math.round(brutto / 1.23 * 100) / 100 * 1.3 * 100) / 100;   // netto + 30% narzutu

test('Kallipso: moskitiera, próg w górę, profil rozporowy sam powyżej 150 cm, limit gwarancji', async () => {
  const k = await wczytaj('kallipso-moskitiery');
  const a = policzPozycje(k, poz({ produkt: 'K-MOL', tkanina: 'BIALY', szer_cm: 55, wys_cm: 115 }), 1);   // przykład z warunków cennika: 60 × 120 = 142 zł
  assert.equal(a.cena_jedn, zN(142));
  assert.match(a.opis, /kolor biały/);
  const b = policzPozycje(k, poz({ produkt: 'K-MOS', tkanina: null, szer_cm: 100, wys_cm: 160 }), 1);
  assert.deepEqual(b.dodatki.map(d => d.code), ['profil-rozporowy']);
  assert.equal(b.cena_bazowa, zN(155));
  const c = policzPozycje(k, poz({ produkt: 'K-MOL', tkanina: 'ZDAB-LUX', szer_cm: 150, wys_cm: 200 }), 1);
  assert.equal(c.cena_bazowa, zN(457));
  assert.ok(c.uwagi.some(u => /gwarancji/.test(u)));
});

test('Kallipso: żaluzja elektryczna pyta o napęd, Premium wg szerokości, błąd druku, kolor z limitem szerokości', async () => {
  const k = await wczytaj('kallipso-zaluzje');
  const bez = policzPozycje(k, poz({ produkt: 'K-ZD50E', tkanina: '50-001', szer_cm: 120, wys_cm: 150 }), 1);
  assert.match(bez.braki[0], /jaki napęd/);
  const e = policzPozycje(k, poz({ produkt: 'K-ZD50E', tkanina: '50-001', szer_cm: 120, wys_cm: 150, dodatki: ['naped-yooda-sl', 'premium'] }), 1);
  assert.deepEqual(e.dodatki.map(d => d.kwota), [zN(415), zN(78)]);
  assert.equal(e.cena_bazowa, zN(1050));
  const druk = policzPozycje(k, poz({ produkt: 'K-ZB35', tkanina: null, szer_cm: 170, wys_cm: 110 }), 1);
  assert.ok(druk.uwagi.some(u => /błąd druku/.test(u)));
  const wasko = policzPozycje(k, poz({ produkt: 'K-ZD50', tkanina: '50-003', szer_cm: 300, wys_cm: 150 }), 1);
  assert.equal(wasko.razem, null);
  assert.equal(policzPozycje(k, poz({ produkt: 'K-ZD50', tkanina: '50-001', szer_cm: 300, wys_cm: 150 }), 1).cena_jedn, zN(1720));
});

test('pilot bez wymiarów nie liczy się do montażu', async () => {
  const k = await wczytaj('kallipso-zaluzje');
  const o = policzOferte(k, { pozycje: [poz({ produkt: 'K-SOMFY', tkanina: 'SITUO1', szer_cm: null, wys_cm: null }), poz({ produkt: 'K-ZA25', tkanina: 'A25-900', szer_cm: 60, wys_cm: 60, ilosc: 2 })], montaz: true, rabat_pct: 0, vat_pct: 8, klient: { telefon: '1' } });
  assert.equal(o.kompletna, true);
  assert.equal(o.pozycje[0].cena_jedn, zN(254));
  assert.equal(o.montaz?.ilosc, 2);
});

test('montaż w narzucie cennika: bez osobnej kwoty i bez pytania, w mieszanej ofercie płatny tylko za resztę', async () => {
  const kal = await wczytaj('kallipso-zaluzje');
  kal.produkty.forEach(p => { p.montaz_w_cenie = true; });
  const k: Katalog = { produkty: [...K.produkty, ...kal.produkty], tkaniny: [...K.tkaniny, ...kal.tkaniny], komorki: [...K.komorki, ...kal.komorki], dodatki: [...K.dodatki, ...kal.dodatki.filter(d => !d.usluga)] };
  const zal = poz({ produkt: 'K-ZA25', tkanina: 'A25-900', szer_cm: 60, wys_cm: 60, ilosc: 2 });
  const licz = (pozycje: Pozycja[], montaz: boolean | null) => policzOferte(k, { pozycje, montaz, rabat_pct: 0, vat_pct: 8, klient: { telefon: '1' } });
  const sam = licz([zal], null);
  assert.equal(sam.kompletna, true);
  assert.equal(sam.montaz, null);
  assert.equal(sam.netto, sam.pozycje[0].razem);
  assert.equal(montazWCenie(sam), 'Montaż w cenie');
  assert.equal(licz([zal], true).netto, sam.netto);
  assert.equal(montazWCenie(licz([zal], false)), null);
  const mix = licz([zal, poz({ ilosc: 3 })], true);
  assert.deepEqual(mix.montaz, { ilosc: 3, cena: 60, razem: 180 });
  assert.equal(montazWCenie(mix), 'Montaż pozostałych (2 szt.) w cenie');
  assert.match(licz([zal, poz({})], null).braki.join(), /montażem/);
});

test('klient płaci cenę brutto z cennika + 30% co do grosza, przy każdej stawce VAT', async () => {
  const k = await wczytaj('kallipso-zaluzje');
  const cena = 123, dokladnie = cena / 1.23;
  k.produkty.forEach(p => { p.montaz_w_cenie = true; p.klient_brutto = true; p.vat_cennika = 23; });
  const kod = k.produkty.find(p => p.code === 'K-ZA25')!.id;
  k.komorki.filter(c => c.product_id === kod).forEach(c => { c.cena = dokladnie; });
  const zal = (ilosc: number) => poz({ produkt: 'K-ZA25', tkanina: 'A25-900', szer_cm: 60, wys_cm: 60, ilosc });
  for (const vat_pct of [8, 23, 0]) for (const ilosc of [1, 3, 7]) {
    const licz = (rabat_pct: number) => policzOferte(k, { pozycje: [zal(ilosc)], montaz: true, rabat_pct, vat_pct, klient: { telefon: '1' } });
    const w = licz(0);
    assert.equal(w.brutto, Math.round(15990 * ilosc) / 100);
    assert.equal(Math.round((w.netto + w.vat) * 100), Math.round(w.brutto * 100));
    assert.equal(w.koszt, 100 * ilosc);
    const r = licz(10);
    assert.equal(r.brutto, Math.round(14391 * ilosc) / 100);
    assert.equal(Math.round((r.netto_przed_rabatem - r.rabat) * 100), Math.round(r.netto * 100));
  }
});

test('ogólna nazwa: pyta o rodzaj żaluzji, a nie wymienia moskitier', async () => {
  const m = await wczytaj('kallipso-moskitiery'), z = await wczytaj('kallipso-zaluzje');
  const k: Katalog = { produkty: [...m.produkty, ...z.produkty], tkaniny: [...m.tkaniny, ...z.tkaniny], komorki: [...m.komorki, ...z.komorki], dodatki: [...m.dodatki, ...z.dodatki] };
  const pytanie = (produkt: string | null) => policzPozycje(k, poz({ produkt, tkanina: null, szer_cm: 100, wys_cm: 150, ilosc: 6 }), 2).braki[0];
  assert.match(pytanie('żaluzja'), /^Pozycja 2: żaluzja, ale jaki rodzaj\? Mam: aluminiowa 16 \/ 25 \/ 50 mm;.*drewniana 25 \/ 50 mm.*także: elektryczna/);
  assert.doesNotMatch(pytanie('żaluzje'), /moskitier/);
  assert.deepEqual(podobneProdukty(k, 'moskitiera okienna').map(p => p.code), ['K-MOS', 'K-MOL', 'K-MRO']);
  assert.deepEqual(podobneProdukty(k, 'żaluzje drewniane 25 mm').map(p => p.code), ['K-ZD25', 'K-ZD25E']);
  for (const [n, kod] of [['żaluzje aluminiowe 25 mm', 'K-ZA25'], ['Żaluzja drewniana 50 mm elektryczna', 'K-ZD50E'], ['k-za25', 'K-ZA25'], ['żaluzja', 'żaluzja'], ['plisa', 'plisa']]) assert.equal(kodProduktu(k, n), kod);
  assert.match(opisRodzajow(podobneProdukty(k, 'moskitiery')), /okienna standard; okienna lux; drzwiowa/);
  for (const obce of ['roleta rzymska / plisa', 'markiza tarasowa', 'roleta zewnętrzna elektryczna']) {
    assert.deepEqual(podobneProdukty(k, obce), []);
    assert.match(pytanie(obce), /nie mam w cenniku.*\(mam: moskitiera, żaluzja\)/);
  }
  assert.match(pytanie(null), /jaki produkt \(mam: moskitiera, żaluzja\)/);
});

test('rolety zewnętrzne: cena brutto za m², minimum 1,5 m², napęd obowiązkowy, montaż 20% od rolety z napędem', async () => {
  const d = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./cenniki/rolety-zewnetrzne.json', import.meta.url), 'utf8'));
  const r = d.produkty[0];
  const k: Katalog = {
    produkty: [...K.produkty, { ...r, id: 'RZ', price_list_id: 'R', cennik: 'Własny', narzut_pct: 0, rabat_pct: 0, grupy: r.komorki.map((c: any) => c[0]), klient_brutto: true, vat_cennika: 0, montaz_pct: d.montaz_pct, ceny_sprzedazy: true }],
    tkaniny: [...K.tkaniny, ...d.tkaniny.map((t: any) => ({ ...t, price_list_id: 'R' }))],
    komorki: [...K.komorki, ...r.komorki.map(([grupa, szer_do, wys_do, cena]: any) => ({ product_id: 'RZ', grupa, szer_do, wys_do, cena, reczna: false }))],
    dodatki: [...K.dodatki, ...d.dodatki.map((e: any) => ({ ...e, product_id: 'RZ', price_list_id: 'R', usluga: false }))],
  };
  const rz = (o: object) => poz({ produkt: 'RZ', tkanina: 'STANDARD', szer_cm: 100, wys_cm: 100, dodatki: ['naped-klawisz'], ...o });
  const licz = (pozycje: Pozycja[], montaz: boolean | null, vat_pct = 8, rabat_pct = 0) => policzOferte(k, { pozycje, montaz, rabat_pct, vat_pct, klient: { telefon: '1' } });
  for (const vat of [8, 23, 0]) {
    assert.equal(licz([rz({})], null, vat).brutto, 1.2 * (1.5 * 400 + 330));                                                  // 1 m² liczone jak 1,5
    assert.equal(licz([rz({ szer_cm: 150, wys_cm: 200, tkanina: 'DREWNO', dodatki: ['naped-radio'] })], false, vat).brutto, 1.2 * (3 * 440 + 490));   // montaż zawsze, nawet przy „bez montażu”
    assert.equal(licz([rz({ ilosc: 3, dodatki: ['naped-aplikacja'] })], true, vat).brutto, 4248);                            // 3 × 1180 + 20%
    assert.equal(licz([rz({ ilosc: 3, dodatki: ['naped-aplikacja'] })], true, vat, 10).brutto, 3823.2);
  }
  const w = licz([rz({})], true);
  assert.equal(w.montaz?.razem_brutto, 186);
  assert.equal(opisMontazu(w.montaz!), '1 szt (20% ceny)');
  assert.equal(w.marza, null);
  assert.match(licz([rz({ dodatki: [] })], true).braki.join(), /jaki napęd/);
  assert.match(licz([rz({ tkanina: null })], true).braki.join(), /jaki kolor/);
  assert.equal(licz([rz({})], null).kompletna, true);
  assert.match(licz([rz({}), poz({})], null).braki.join(), /montażem/);
  assert.equal(licz([rz({}), poz({ ilosc: 2 })], false).montaz?.razem_brutto, 186);                                       // „bez montażu” dotyczy tylko reszty
  // napędy osobno i łączna powierzchnia
  for (const vat of [8, 23, 0]) for (const ilosc of [1, 3, 7]) {
    const n = licz([rz({ ilosc })], null, vat).pozycje[0];
    assert.equal(n.napedy?.[0].razem_brutto, 330 * ilosc);
    assert.equal(n.bez_napedu?.razem_brutto, 600 * ilosc);
    assert.equal(n.bez_napedu?.razem, Math.round(60000 * ilosc / (1 + vat / 100)) / 100);
    assert.equal(n.napedy![0].razem_brutto! + n.bez_napedu!.razem_brutto!, n.razem_brutto);
    assert.equal(n.bez_napedu?.cena_jedn, Math.round(60000 / (1 + vat / 100)) / 100);
  }
  const pow = licz([rz({ ilosc: 2 }), rz({ szer_cm: 150, wys_cm: 200 }), poz({})], true);
  assert.deepEqual(pow.m2, { liczone: 6, z_wymiarow: 5 });
  assert.equal(opisM2(pow), 'Łączna powierzchnia do wyceny: 6,00 m² (z wymiarów 5,00 m²)');
  assert.equal(opisM2Pozycji(pow.pozycje[0]), '1,00 m², liczone jako 1,50 m² × 2 szt.');
  assert.equal(opisM2(licz([rz({ szer_cm: 150, wys_cm: 200 })], true)), 'Łączna powierzchnia: 3,00 m²');
  assert.equal(opisM2(licz([poz({})], true)), null);
  // obok zwykłego produktu: 60 zł netto za sztukę + 20% rolety
  const mix = licz([rz({}), poz({ ilosc: 2 })], true);
  assert.equal(mix.montaz?.ilosc, 3);
  assert.equal(mix.montaz?.razem_brutto, 129.6 + 186);
  assert.equal(mix.brutto, 930 + 550 * 1.08 + 129.6 + 186);
  // same sumy, bez wymiarów okien: 46 m², 13 okien, 16 napędów
  const suma = (o: object = {}) => rz({ szer_cm: null, wys_cm: null, tkanina: 'DREWNO', ilosc: 13, razem_m2: 46, napedow: 16, dodatki: ['naped-radio'], ...o });
  for (const vat of [8, 23, 0]) {
    const s = licz([suma()], null, vat), p = s.pozycje[0];
    assert.equal(s.brutto, 33696);                                                                                          // (46 × 440 + 16 × 490) + 20%
    assert.equal(p.bez_napedu?.razem_brutto, 20240);
    assert.equal(p.bez_napedu?.ile, '46,00 m²');
    assert.equal(p.napedy?.[0].razem_brutto, 7840);
    assert.equal(p.napedy?.[0].ile, '16 szt.');
    assert.equal(s.montaz?.ilosc, 13);
    assert.equal(s.z_sum, true);
    assert.equal(opisM2(s), 'Łączna powierzchnia: 46,00 m²');
    assert.equal(opisM2Pozycji(p), 'łącznie 46,00 m²');
  }
  assert.equal(licz([suma({ razem_m2: 10 })], null).pozycje[0].bez_napedu?.razem_brutto, 13 * 1.5 * 440);                  // nie mniej niż minimum na sztukę
  assert.match(licz([suma({ napedow: null })], null).pozycje[0].uwagi.join(), /po jednym na okno/);
  assert.match(licz([suma({ ilosc: null })], null).braki.join(), /ile okien/);
  assert.match(licz([suma({ dodatki: [] })], null).braki.join(), /jaki napęd/);
  const zWym = licz([suma({ szer_cm: 100, wys_cm: 200, ilosc: 1 })], null);                                                // wymiary mają pierwszeństwo
  assert.equal(zWym.z_sum, undefined);
  assert.equal(zWym.brutto, 1.2 * (2 * 440 + 490));
  assert.match(licz([poz({ szer_cm: null, wys_cm: null, razem_m2: 46 })], true).braki.join(), /jakie wymiary/);            // cena z siatki: bez wymiarów się nie da
  assert.equal(licz([suma({ cena_brutto: 1000 })], null).brutto, 15600);
  // cena ręczna (netto): procent liczy się od niej
  assert.equal(licz([rz({ cena_reczna: 1000 })], true).brutto, 1296);
  assert.equal(kodProduktu(k, 'rolety zewnętrzne'), 'RZ');
});

test('VAT wg produktu i klienta: moskitiery i żaluzje 23%, rolety zewnętrzne 8% osoba / 23% firma, także w jednej ofercie', async () => {
  const kal = await wczytaj('kallipso-zaluzje');
  kal.produkty.forEach(p => Object.assign(p, { montaz_w_cenie: true, klient_brutto: true, vat_cennika: 23, vat_osoba: 23, vat_firma: 23 }));
  const kod = kal.produkty.find(p => p.code === 'K-ZA25')!.id;
  kal.komorki.filter(c => c.product_id === kod).forEach(c => { c.cena = 100; });   // 123 brutto + 30% = 159,90
  const k: Katalog = {
    produkty: [...K.produkty, ...kal.produkty, { id: 'RZ', code: 'RZ', name: 'Roleta zewnętrzna', category: 'roleta zewnętrzna', tryb: 'm2', min_m2: 1.5, min_w: null, max_w: null, min_h: null, max_h: null, price_list_id: 'R', cennik: 'Własny',
      narzut_pct: 0, rabat_pct: 0, grupy: [''], klient_brutto: true, vat_cennika: 0, montaz_pct: 20, ceny_sprzedazy: true, vat_osoba: 8, vat_firma: 23 }],
    tkaniny: [...K.tkaniny, ...kal.tkaniny], dodatki: K.dodatki,
    komorki: [...K.komorki, ...kal.komorki, { product_id: 'RZ', grupa: '', szer_do: 0, wys_do: 0, cena: 400, reczna: false }],
  };
  const zal = poz({ produkt: 'K-ZA25', tkanina: 'A25-900', szer_cm: 60, wys_cm: 60 }), rz = poz({ produkt: 'RZ', tkanina: null, szer_cm: 100, wys_cm: 200 });
  const licz = (pozycje: Pozycja[], firma: boolean | null, rabat_pct = 0, vat_pct = 8) => policzOferte(k, { pozycje, montaz: true, rabat_pct, vat_pct, klient: { telefon: '1', firma } });
  const stawki = (w: ReturnType<typeof licz>) => w.stawki!.map(s => s.stawka);
  for (const vat_pct of [8, 23, 0]) {   // stawka z oferty nie ma tu znaczenia
    assert.deepEqual(stawki(licz([zal], null, 0, vat_pct)), [23]);
    assert.deepEqual(stawki(licz([zal], true, 0, vat_pct)), [23]);
    assert.deepEqual(stawki(licz([rz], null, 0, vat_pct)), [8]);
    assert.deepEqual(stawki(licz([rz], true, 0, vat_pct)), [23]);
  }
  assert.equal(licz([zal], null).vat_wg_klienta, false);
  const mix = licz([zal, rz], false);
  assert.equal(mix.brutto, 159.9 + 960);                                    // kwota brutto bez zmian: 159,90 + (800 + 20%)
  assert.deepEqual(mix.stawki, [{ stawka: 8, netto: 888.89, vat: 71.11, brutto: 960 }, { stawka: 23, netto: 130, vat: 29.9, brutto: 159.9 }]);
  assert.equal(mix.netto, 1018.89);
  assert.equal(mix.vat, 101.01);
  assert.equal(mix.vat_wg_klienta, true);
  assert.deepEqual(stawki(licz([zal, rz], true)), [23]);
  assert.equal(licz([zal, rz], true).brutto, mix.brutto);
  const rab = licz([zal, rz], false, 10);
  assert.equal(rab.brutto, 143.91 + 864);
  assert.equal(rab.rabat_brutto, 111.99);
  assert.equal(Math.round((rab.netto_przed_rabatem - rab.rabat) * 100), Math.round(rab.netto * 100));
  // produkt bez stawki w cenniku: stawka z oferty, jego montaż (60 zł netto) też
  const trzy = licz([zal, rz, poz({})], false, 0, 0);
  assert.deepEqual(stawki(trzy), [0, 8, 23]);
  assert.equal(trzy.montaz?.razem_brutto, 60 + 160);
  assert.equal(trzy.brutto, mix.brutto + 275 + 60);
  // cena ręczna jest netto, VAT wg produktu
  assert.equal(licz([{ ...zal, cena_reczna: 100 }], false).brutto, 123);
});

test('cenniki w plikach mają stawki VAT dla osoby i firmy', async () => {
  for (const [plik, osoba, firma] of [['kallipso-moskitiery', 23, 23], ['kallipso-zaluzje', 23, 23], ['rolety-zewnetrzne', 8, 23]] as const) {
    const d = JSON.parse(await (await import('node:fs/promises')).readFile(new URL(`./cenniki/${plik}.json`, import.meta.url), 'utf8'));
    assert.deepEqual([d.vat_osoba, d.vat_firma], [osoba, firma]);
  }
});

test('rabat kwotowy brutto dzieli się na stawki VAT i zgadza co do grosza', async () => {
  const k = await wczytaj('kallipso-moskitiery'), r = await wczytaj('rolety-zewnetrzne');
  const razem: Katalog = { produkty: [...k.produkty, ...r.produkty], tkaniny: [...k.tkaniny, ...r.tkaniny], komorki: [...k.komorki, ...r.komorki], dodatki: [...k.dodatki, ...r.dodatki] };
  // jak w bazie: oba cenniki mają cenę brutto dla klienta, niezależną od VAT
  razem.produkty.forEach(p => { p.klient_brutto = true; p.vat_cennika = 23; });
  const pozycje = [poz({ produkt: 'RZ', tkanina: 'STANDARD', szer_cm: 120, wys_cm: 150, ilosc: 2, dodatki: ['naped-klawisz'] }), poz({ produkt: 'K-MOL', tkanina: 'BIALY' })];
  const licz = (o: object = {}) => policzOferte(razem, { pozycje, montaz: true, rabat_pct: 0, vat_pct: 8, klient: { imie_nazwisko: 'X' }, ...o });
  const pelna = licz();
  for (const rabat_zl of [200, 0.01, 333.33, pelna.brutto]) {
    const w = licz({ rabat_zl });
    assert.equal(w.brutto, Math.round((pelna.brutto - rabat_zl) * 100) / 100, `rabat ${rabat_zl}`);
    assert.equal(w.rabat_brutto, rabat_zl);
    assert.equal(Math.round((w.netto + w.vat) * 100), Math.round(w.brutto * 100));
    assert.equal(Math.round((w.netto_przed_rabatem - w.rabat) * 100), Math.round(w.netto * 100));
  }
  assert.equal(licz({ rabat_zl: 1e6 }).brutto, 0);   // nigdy poniżej zera
  // z rabatem procentowym: najpierw procent, potem kwota
  assert.equal(licz({ rabat_pct: 10, rabat_zl: 100 }).brutto, Math.round((licz({ rabat_pct: 10 }).brutto - 100) * 100) / 100);
  // VAT podany wprost: jedna stawka, kwota dla klienta ta sama
  const v = licz({ vat_reczny: 23 });
  assert.deepEqual(v.stawki?.map(s => s.stawka), [23]);
  assert.equal(v.brutto, pelna.brutto);
  assert.equal(v.vat_wg_klienta, false);
});

test('cena brutto podana przez szefa: co do grosza, także poza cennikiem', () => {
  const o = (x: object) => policzOferte(K, { pozycje: [poz(x)], montaz: false, rabat_pct: 0, vat_pct: 8, klient: { imie_nazwisko: 'X' } });
  assert.equal(o({ cena_brutto: 500, ilosc: 3 }).brutto, 1500);
  assert.equal(o({ cena_brutto: 99.99, ilosc: 7 }).brutto, 699.93);
  assert.equal(o({ cena_brutto: 500, cena_reczna: 10 }).brutto, 500);
  const markiza = o({ produkt: 'markiza tarasowa', tkanina: null, cena_brutto: 5000 });
  assert.equal(markiza.brutto, 5000);
  assert.deepEqual(markiza.braki, []);
});

test('opis rabatu', () => {
  assert.equal(opisRabatu({ rabat_pct: 0, rabat_zl: 0 }), null);
  assert.equal(opisRabatu({ rabat_pct: 5 }), 'Rabat 5%');
  assert.equal(opisRabatu({ rabat_pct: 0, rabat_zl: 200 }), 'Rabat');
  assert.match(opisRabatu({ rabat_pct: 5, rabat_zl: 200 })!, /^Rabat 5% \+ 200,00/);
});

test('gwarancja: silniki tylko z napędem, montaż tylko z montażem', () => {
  const lista: Gwarancja[] = [{ nazwa: 'silniki elektryczne', lata: 5, kiedy: 'naped' }, { nazwa: 'montaż', lata: 2, kiedy: 'montaz' }, { nazwa: 'tkaniny', lata: 1, kiedy: 'zawsze' }];
  const g = (pozycje: Pozycja[], montaz: boolean) => opisGwarancji({ gwarancje: dobierzGwarancje(policzOferte(K, { pozycje, montaz, rabat_pct: 0, vat_pct: 8, klient: { telefon: '600100200' } }), lista) });
  assert.equal(g([poz({ dodatki: ['silnik'] }), poz({})], true), 'Gwarancja: silniki elektryczne 5 lat, montaż 2 lata, tkaniny 1 rok');
  assert.equal(g([poz({})], true), 'Gwarancja: montaż 2 lata, tkaniny 1 rok');
  assert.equal(g([poz({ dodatki: ['silnik'] })], false), 'Gwarancja: silniki elektryczne 5 lat, tkaniny 1 rok');
  // spoza cennika, cena ręczna: decyduje nazwa; pilot to nie silnik
  assert.match(g([poz({ produkt: 'Markiza elektryczna', cena_reczna: 900 })], false)!, /silniki/);
  assert.doesNotMatch(g([poz({ produkt: 'Pilot do napędu', cena_reczna: 90 })], false)!, /silniki/);
  assert.equal(opisGwarancji({}), null);
  assert.deepEqual([1, 2, 5, 12, 22, 25].map(ileLat), ['1 rok', '2 lata', '5 lat', '12 lat', '22 lata', '25 lat']);
});
