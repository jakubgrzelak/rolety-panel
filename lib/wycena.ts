// Liczenie ceny z cennika. Czyste funkcje (bez bazy), żeby dało się je łatwo testować.
// Zasada: cenę zawsze liczy ten kod. AI tylko rozumie wiadomość i wskazuje produkt, tkaninę i wymiary.

export interface Produkt {
  id: string; code: string; name: string; category: string; tryb: 'siatka' | 'm2' | 'szt'; notes?: string; min_m2: number | null;
  min_w: number | null; max_w: number | null; min_h: number | null; max_h: number | null;
  price_list_id: string; cennik: string; narzut_pct: number; rabat_pct: number; grupy: string[];
  montaz_w_cenie?: boolean;                 // narzut cennika obejmuje już montaż
  klient_brutto?: boolean;                  // klient płaci cenę brutto z cennika + narzut, bez względu na VAT oferty
  vat_cennika?: number;                     // VAT zawarty w cenach dostawcy (do klient_brutto)
  montaz_pct?: number | null;               // montaż jako % ceny produktu z dodatkami, zamiast kwoty za sztukę; doliczany zawsze, bez pytania
  vat_osoba?: number | null; vat_firma?: number | null;   // stawka VAT dla klienta (osoba prywatna / firma); null = stawka z oferty
  ceny_sprzedazy?: boolean;                 // własny cennik: ceny końcowe dla klienta, koszt zakupu nieznany
}
export interface Tkanina { code: string; name: string; grupa: string; products: string[]; price_list_id: string; max_w?: number | null }
export interface Komorka { product_id: string; grupa: string; szer_do: number; wys_do: number; cena: number | null; reczna: boolean; pewnosc?: string | null }
export interface Dodatek { code: string; name: string; rodzaj: 'za_szt' | 'procent' | 'za_m2' | 'za_mb' | 'wg_szer'; wartosc: number | null; product_id: string | null; price_list_id: string | null; usluga: boolean;
  progi?: [number, number][] | null;        // wg_szer: [szerokość do (cm), zł]
  wybor?: string | null;                    // trzeba wskazać jeden z dodatków o tym samym „wybor” (np. naped)
  auto_od?: number | null;                  // dolicza się sam, gdy szerokość albo wysokość przekracza tyle cm
}
export interface Katalog { produkty: Produkt[]; tkaniny: Tkanina[]; komorki: Komorka[]; dodatki: Dodatek[] }

export interface Pozycja {
  pomieszczenie: string | null; produkt: string | null; tkanina: string | null;
  szer_cm: number | null; wys_cm: number | null; ilosc: number | null;
  dodatki: string[]; uwagi: string | null;
  cena_reczna?: number | null;              // z panelu: netto za sztukę
  cena_brutto?: number | null;              // od szefa przez bota: brutto za sztukę, wygrywa z cena_reczna
  razem_m2?: number | null;                 // znamy tylko sumę m² wszystkich sztuk, bez wymiarów (produkty z ceną za m²); wymiary mają pierwszeństwo
  napedow?: number | null;                  // przy razem_m2: ile napędów łącznie (jedno okno może mieć dwa)
}
export interface OfertaWejscie { pozycje: Pozycja[]; montaz: boolean | null; rabat_pct: number; vat_pct: number;
  rabat_zl?: number;                        // rabat kwotowy brutto, po rabacie procentowym
  vat_reczny?: number | null;               // jedna stawka dla całej oferty, podana wprost; null = według produktu i klienta
  klient: { imie_nazwisko?: string | null; telefon?: string | null; adres?: string | null; firma?: boolean | null };
  bez_klienta?: boolean;                    // szybka wycena: nie pytamy, dla kogo
}

export interface Kwoty { cena_jedn: number; razem: number; razem_brutto: number | null; vat?: number;
  ile?: string;                             // czego dotyczy cena_jedn, gdy nie sztuk pozycji: „46,00 m²”, „16 szt.”
}
export interface WynikPozycji {
  nazwa: string; opis: string; ilosc: number;
  cena_bazowa: number | null;               // z cennika (po narzucie), za sztukę
  dodatki: { code: string; name: string; kwota: number }[];
  cena_jedn: number | null; razem: number | null;
  napedy?: (Kwoty & { code: string; name: string })[];   // napędy wypisane na ofercie osobno (są też w dodatki i w cenie pozycji)
  bez_napedu?: Kwoty;                       // reszta ceny pozycji, gdy są napedy
  m2?: { liczone: number; z_wymiarow: number };          // za sztukę, tylko produkty z ceną za m²
  z_sum?: { m2: number };                   // policzone z łącznej powierzchni, bez wymiarów okien
  ile?: string;                             // jak w Kwoty
  razem_brutto?: number | null;             // tylko cenniki klient_brutto: dokładna kwota dla klienta, netto jest z niej wyliczone
  vat?: number;                             // stawka VAT tej pozycji; brak w starszych wyliczeniach = stawka z oferty
  zrodlo: string;                           // skąd cena, po ludzku
  reczna: boolean;
  koszt: number | null;                     // nasz koszt zakupu (po rabacie u dostawcy), razem
  braki: string[];                          // czego brakuje (blokuje)
  uwagi: string[];                          // ostrzeżenia (nie blokują, np. cena do uzupełnienia)
}
export interface Montaz {
  ilosc: number;
  cena: number | null;                      // stawka za sztukę; null = brak stawki albo montaż liczony (też) procentem
  razem: number;                            // netto
  razem_brutto?: number;                    // gdy jest procent albo inna stawka niż na ofercie: dokładna kwota dla klienta
  pct?: number[];                           // procenty ceny produktów, z których policzono montaż
}
/** Gwarancja z ustawień firmy. `kiedy`: przy jakiej ofercie ją pokazać. */
export interface Gwarancja { nazwa: string; lata: number; kiedy: 'naped' | 'montaz' | 'zawsze' }
export interface StawkaVat { stawka: number; netto: number; vat: number; brutto: number }
export interface Wyliczenie {
  pozycje: WynikPozycji[];
  montaz: Montaz | null;
  montaz_w_cenie: number;                   // ile sztuk ma montaż wliczony w cenę (0 = żadna albo oferta bez montażu)
  m2?: { liczone: number; z_wymiarow: number } | null;   // łączna powierzchnia pozycji z ceną za m²
  netto_przed_rabatem: number; rabat: number; netto: number; vat: number; brutto: number;
  stawki?: StawkaVat[];                     // sumy po rabacie osobno dla każdej stawki VAT (rosnąco); brak w starszych wyliczeniach
  rabat_brutto?: number;
  z_sum?: boolean;                          // choć jedna pozycja bez wymiarów, policzona z łącznej powierzchni
  ma_naped?: boolean;                       // jest choć jeden napęd elektryczny
  gwarancje?: Gwarancja[];                  // pokazywane klientowi; z ustawień firmy w chwili przeliczenia
  vat_wg_klienta?: boolean;                 // jest pozycja, której stawka zależy od tego, czy klient to firma
  koszt: number | null; marza: number | null;
  do_uzupelnienia: number;                  // ile pozycji bez ceny
  braki: string[];                          // pytania w kolejności, pierwsze = najważniejsze
  uwagi_oferty?: string[];                  // ostrzeżenia do całej oferty
  kompletna: boolean;
}

export const zl = (n: number) => Math.round(n * 100) / 100;
export const kwota = (n: number | null | undefined) => n == null ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions).format(n) + ' zł';

export function znajdzProdukt(k: Katalog, code: string | null) {
  if (!code) return null;
  const c = code.trim().toLowerCase();
  return k.produkty.find(p => p.code.toLowerCase() === c) ?? null;
}
export function znajdzTkanine(k: Katalog, p: Produkt, code: string | null) {
  if (!code) return null;
  const c = code.trim().toLowerCase();
  return k.tkaniny.find(t => t.price_list_id === p.price_list_id && (t.code.toLowerCase() === c || t.name.toLowerCase() === c)
    && (!t.products.length || t.products.includes(p.code))) ?? null;
}

/** Powierzchnia jednej sztuki: z wymiarów i ta, za którą płaci klient (nie mniej niż minimum produktu). */
const powierzchnia = (p: Produkt, szer: number, wys: number) => ({ liczone: Math.max((szer * wys) / 1e4, p.min_m2 ?? 0), z_wymiarow: (szer * wys) / 1e4 });

/** Cena z siatki: najmniejszy próg szerokości ≥ szer i najmniejszy próg wysokości ≥ wys. */
export function cenaZSiatki(k: Katalog, p: Produkt, grupa: string, szer: number, wys: number) {
  const cells = k.komorki.filter(c => c.product_id === p.id && c.grupa === grupa);
  if (p.tryb === 'szt') {
    const c = cells[0];
    return !c || c.cena == null ? null : { cena: c.cena, reczna: c.reczna, pewnosc: c.pewnosc ?? null, opis: 'cena za sztukę' };
  }
  if (p.tryb === 'm2') {
    const c = cells[0];
    if (!c || c.cena == null) return null;
    const m2 = powierzchnia(p, szer, wys).liczone;
    return { cena: zl(c.cena * m2), reczna: c.reczna, pewnosc: c.pewnosc ?? null, opis: `${kwota(c.cena)}/m² × ${m2.toFixed(2).replace('.', ',')} m²` };
  }
  const sz = [...new Set(cells.map(c => c.szer_do))].sort((a, b) => a - b).find(s => s >= szer);
  const wy = [...new Set(cells.map(c => c.wys_do))].sort((a, b) => a - b).find(h => h >= wys);
  if (sz == null || wy == null) return null;
  const c = cells.find(x => x.szer_do === sz && x.wys_do === wy);
  if (!c || c.cena == null) return null;
  return { cena: c.cena, reczna: c.reczna, pewnosc: c.pewnosc ?? null, opis: `siatka do ${sz}×${wy} cm` };
}

const DODATKI_PRODUKTU = (k: Katalog, p: Produkt) => k.dodatki.filter(d => !d.usluga && (d.product_id === p.id || (!d.product_id && d.price_list_id === p.price_list_id)));
export const dodatkiDla = DODATKI_PRODUKTU;
/** Kolory/tkaniny produktu. */
export const tkaninyDla = (k: Katalog, p: Produkt) => k.tkaniny.filter(f => f.price_list_id === p.price_list_id && (!f.products.length || f.products.includes(p.code)));
/** Jak nazywać wybór „tkaniny”: w żaluzjach i moskitierach to kolor, w pilotach konkretny model. */
export const nazwaTkaniny = (p: Pick<Produkt, 'category' | 'tryb'>) => p.tryb === 'szt' ? 'model' : /żaluz|moskit|zewn/i.test(p.category) ? 'kolor' : 'tkanina';
export const montazUsluga = (k: Katalog) => k.dodatki.find(d => d.usluga && d.code === 'montaz') ?? null;

// ---------- ogólna nazwa („żaluzja”) zamiast konkretnego produktu ----------
const bezOgonkow = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slowa = (s: string) => bezOgonkow(s).split(/[^a-z0-9]+/).filter(x => x && x !== 'mm');
/** To samo słowo mimo odmiany: żaluzja / żaluzje / żaluzji. Liczby muszą być równe. */
const pasuje = (szukane: string, slowo: string) => /^\d+$/.test(szukane) ? szukane === slowo : szukane.length >= 4 && slowo.startsWith(szukane.slice(0, Math.max(4, szukane.length - 2)));

/** Produkty z cennika, o które może chodzić w ogólnej nazwie. Musi się zgadzać sam rodzaj (żaluzja, moskitiera…), reszta słów zawęża. */
export function podobneProdukty(k: Katalog, nazwa: string): Produkt[] {
  const szukane = slowa(nazwa);
  const wyniki = k.produkty.map(p => {
    const rodzaj = [slowa(p.name)[0], ...slowa(p.category)];
    const wszystkie = [...slowa(p.name), ...slowa(p.category)];
    return { p, ile: szukane.some(s => rodzaj.some(r => pasuje(s, r))) ? szukane.filter(s => wszystkie.some(x => pasuje(s, x))).length : 0 };
  });
  const max = Math.max(0, ...wyniki.map(w => w.ile));
  return max ? wyniki.filter(w => w.ile === max).map(w => w.p) : [];
}

/** Pełna nazwa zamiast kodu („żaluzje aluminiowe 25 mm”) → kod, ale tylko gdy pasuje dokładnie jeden produkt. */
export function kodProduktu(k: Katalog, nazwa: string | null) {
  if (!nazwa) return nazwa;
  const p = znajdzProdukt(k, nazwa);
  if (p) return p.code;
  const szukane = slowa(nazwa);
  const pelne = podobneProdukty(k, nazwa).filter(x => {
    const n = slowa(x.name);
    return n.every(s => szukane.some(z => pasuje(z, s))) && szukane.every(z => n.some(s => pasuje(z, s)));
  });
  return pelne.length === 1 ? pelne[0].code : nazwa;
}

/** Krótka lista do pytania: „aluminiowa 16 / 25 / 50 mm; drewniana 25 / 50 mm; także: elektryczna”. */
export function opisRodzajow(produkty: Produkt[]) {
  if (produkty.length <= 4) return produkty.map(p => p.name.toLowerCase()).join('; ');
  const grupy = new Map<string, string[]>(), odmiany = new Set<string>();
  for (const p of produkty) {
    const [, przed, mm, po] = p.name.toLowerCase().match(/^\S+\s+(.*?)(?:\s*(\d+) mm\s*(.*))?$/) ?? [null, p.name.toLowerCase(), undefined, undefined];
    const g = grupy.get(przed!) ?? [];
    if (mm && !g.includes(mm)) g.push(mm);
    grupy.set(przed!, g);
    if (po) odmiany.add(po);
  }
  const lista = [...grupy].map(([n, mm]) => [n, mm.length && `${mm.join(' / ')} mm`].filter(Boolean).join(' '));
  return [...lista, odmiany.size && `także: ${[...odmiany].join(', ')}`].filter(Boolean).join('; ');
}

/** Stawka VAT pozycji: z cennika produktu (inna dla osoby prywatnej i firmy), a gdy cennik jej nie ma, ta z oferty. */
const stawkaPozycji = (p: Produkt | null, firma: boolean, vatOferty: number) => (firma ? p?.vat_firma : p?.vat_osoba) ?? vatOferty;

export function policzPozycje(k: Katalog, x: Pozycja, nr: number, vatOferty = 8, firma = false, vatReczny: number | null = null): WynikPozycji {
  const ilosc = Math.max(1, Math.round(x.ilosc ?? 1));
  const gdzie = x.pomieszczenie ? ` (${x.pomieszczenie})` : '';
  const braki: string[] = [], uwagi: string[] = [];
  const p = znajdzProdukt(k, x.produkt);
  const vat = vatReczny ?? stawkaPozycji(p, firma, vatOferty);
  // cena podana wprost: brutto (bot) albo netto (panel)
  const wprost = x.cena_brutto != null ? (b => ({ cena_jedn: zl(x.cena_brutto! / (1 + vat / 100)), razem: zl(b / (1 + vat / 100)), razem_brutto: b }))(zl(x.cena_brutto * ilosc))
    : x.cena_reczna != null ? { cena_jedn: x.cena_reczna, razem: zl(x.cena_reczna * ilosc), razem_brutto: null } : null;
  const pusty = (nazwa: string): WynikPozycji => ({ nazwa, opis: '', ilosc, cena_bazowa: null, dodatki: [], cena_jedn: wprost?.cena_jedn ?? null,
    razem: wprost?.razem ?? null, ...(wprost?.razem_brutto != null && { razem_brutto: wprost.razem_brutto }), zrodlo: wprost ? 'cena ręczna' : 'brak ceny', reczna: !!wprost, vat, koszt: null, braki, uwagi });
  if (!p && wprost && x.produkt) return pusty(x.produkt);   // produkt spoza cennika z ceną wpisaną ręcznie
  if (!p) {
    const podobne = x.produkt ? podobneProdukty(k, x.produkt) : [];
    if (podobne.length === 1) {
      braki.push(`Pozycja ${nr}${gdzie}: nie mam w cenniku „${x.produkt}”. Czy chodzi o: ${podobne[0].name.toLowerCase()}?`);
      return pusty(x.produkt!);
    }
    if (podobne.length) {
      braki.push(`Pozycja ${nr}${gdzie}: ${x.produkt}, ale jaki rodzaj? Mam: ${opisRodzajow(podobne)}.`);
      return pusty(x.produkt!);
    }
    // same rodzaje: pierwsze produkty z listy to przy dużym cenniku tylko jeden rodzaj
    const lista = [...new Set(k.produkty.filter(p2 => p2.tryb !== 'szt').map(p2 => p2.category))].join(', ');
    braki.push(x.produkt ? `Pozycja ${nr}${gdzie}: nie mam w cenniku „${x.produkt}”. Który produkt wycenić${lista ? ` (mam: ${lista})` : ''}? Możesz też wpisać cenę ręcznie w panelu.` : `Pozycja ${nr}${gdzie}: jaki produkt${lista ? ` (mam: ${lista})` : ''}?`);
    return pusty(x.produkt ?? `Pozycja ${nr}`);
  }
  const bezWymiaru = p.tryb === 'szt';
  const zSum = p.tryb === 'm2' && x.szer_cm == null && x.wys_cm == null && (x.razem_m2 ?? 0) > 0;
  if (bezWymiaru) { /* pilot, zasilacz: bez wymiarów */ }
  else if (zSum) { if (!x.ilosc) braki.push(`Pozycja ${nr}${gdzie}: ile okien razem?`); }
  else if (x.szer_cm == null && x.wys_cm == null) braki.push(`Pozycja ${nr}${gdzie}: jakie wymiary (szerokość × wysokość w cm)?`);
  else if (x.szer_cm == null) braki.push(`Pozycja ${nr}${gdzie}: jaka szerokość (cm)?`);
  else if (x.wys_cm == null) braki.push(`Pozycja ${nr}${gdzie}: jaka wysokość (cm)?`);
  const maGrupy = p.grupy.some(g => g !== '');
  const t = znajdzTkanine(k, p, x.tkanina);
  if (maGrupy && !t) {
    const dost = tkaninyDla(k, p).map(f => f.name);
    const co = nazwaTkaniny(p), jaka = co === 'model' ? 'Jaki model' : co === 'kolor' ? 'Jaki kolor' : 'Jaka tkanina lub kolor';
    const np = dost.length ? ` (np. ${dost.slice(0, 6).join(', ')})` : '';
    braki.push(x.tkanina ? `Pozycja ${nr}${gdzie}: nie znam ${co === 'model' ? 'modelu' : co === 'kolor' ? 'koloru' : 'tkaniny'} „${x.tkanina}” dla ${p.name}. ${jaka}${np}?` : `Pozycja ${nr}${gdzie}: ${jaka.toLowerCase()}${np}?`);
  }
  const dost = DODATKI_PRODUKTU(k, p);
  const ma = (code: string) => (x.dodatki ?? []).some(c => c.toLowerCase() === code.toLowerCase());
  for (const grupa of !wprost ? new Set(dost.map(d => d.wybor).filter(Boolean)) : []) {
    const z = dost.filter(d => d.wybor === grupa);
    if (!z.some(d => ma(d.code))) braki.push(`Pozycja ${nr}${gdzie}: ${grupa === 'naped' ? 'jaki napęd' : `jaki dodatek (${grupa})`} (np. ${z.slice(0, 3).map(d => d.name.replace(/^Napęd /, '')).join('; ')})?`);
  }
  const opis = [p.name, t && (bezWymiaru ? t.name : `${nazwaTkaniny(p)} ${t.name}`), !bezWymiaru && x.szer_cm != null && x.wys_cm != null && `${x.szer_cm}×${x.wys_cm} cm`, zSum && x.ilosc && `razem ${x.ilosc} szt., bez wymiarów okien`].filter(Boolean).join(', ');
  const w: WynikPozycji = { ...pusty(p.name), nazwa: `${p.name}${gdzie}`, opis };
  if (p.tryb === 'm2' && x.szer_cm != null && x.wys_cm != null) w.m2 = powierzchnia(p, x.szer_cm, x.wys_cm);
  if (zSum) {
    w.z_sum = { m2: x.razem_m2! };
    w.m2 = { liczone: Math.max(x.razem_m2!, ilosc * (p.min_m2 ?? 0)) / ilosc, z_wymiarow: x.razem_m2! / ilosc };
  }
  if (braki.length) return w;
  if (zSum && !wprost) return policzZSum(k, p, t, x, w, vat);

  const szer = bezWymiaru ? 0 : x.szer_cm!, wys = bezWymiaru ? 0 : x.wys_cm!;
  if (!bezWymiaru && ((p.min_w && szer < p.min_w) || (p.max_w && szer > p.max_w) || (p.min_h && wys < p.min_h) || (p.max_h && wys > p.max_h)))
    uwagi.push(`Wymiar ${szer}×${wys} poza zakresem produktu (${p.min_w ?? '?'}–${p.max_w ?? '?'} × ${p.min_h ?? '?'}–${p.max_h ?? '?'} cm).`);
  if (t?.max_w && szer > t.max_w) uwagi.push(`${t.name}: ten kolor tylko do ${t.max_w} cm szerokości.`);
  const baza = uwagi.length ? null : cenaZSiatki(k, p, maGrupy ? t!.grupa : '', szer, wys);
  if (!baza && !uwagi.length) uwagi.push('Brak ceny w cenniku dla tego wymiaru.');

  if (baza?.pewnosc === 'niepewne' && !baza.reczna) uwagi.push('Cena w cenniku dostawcy wygląda na błąd druku. Sprawdź ją u dostawcy.');
  if (baza?.pewnosc === 'bez_gwarancji') uwagi.push('Ten wymiar przekracza limit gwarancji producenta.');
  if (baza && !t && !bezWymiaru) {
    const kolory = tkaninyDla(k, p), szerokie = kolory.filter(f => !f.max_w || f.max_w >= szer);
    if (szerokie.length && szerokie.length < kolory.length) uwagi.push(`Ta szerokość tylko w kolorach: ${szerokie.map(f => f.name).join(', ')}.`);
  }

  const narzut = 1 + (p.narzut_pct || 0) / 100;
  // cena dla klienta: zwykle netto; w cennikach klient_brutto brutto, a netto wychodzi z niej na końcu
  const naBrutto = p.klient_brutto ? 1 + (p.vat_cennika || 0) / 100 : 1;
  const naNetto = (v: number) => p.klient_brutto ? zl(v / (1 + vat / 100)) : v;
  const klient = (katalog: number) => zl(katalog * naBrutto * narzut);
  const bazaKlient = baza ? klient(baza.cena) : null;
  const m2 = (szer * wys) / 1e4;
  const auto = bezWymiaru ? [] : dost.filter(d => d.auto_od && Math.max(szer, wys) > d.auto_od && !ma(d.code)).map(d => d.code);
  const dodatki: WynikPozycji['dodatki'] = [];
  let kosztDod = 0;
  for (const code of [...(x.dodatki ?? []), ...auto]) {
    const d = dost.find(z => z.code.toLowerCase() === code.toLowerCase());
    if (!d) { uwagi.push(`Nieznany dodatek „${code}” (pominięty).`); continue; }
    const wart = d.rodzaj === 'wg_szer' ? [...(d.progi ?? [])].sort((a, b) => a[0] - b[0]).find(([do_]) => szer <= do_)?.[1] ?? null : d.wartosc;
    if (wart == null && d.rodzaj === 'wg_szer') { uwagi.push(`Dodatek „${d.name}”: brak ceny dla szerokości ${szer} cm.`); continue; }
    if (wart == null) { uwagi.push(`Dodatek „${d.name}” bez ceny.`); continue; }
    const katalog = d.rodzaj === 'za_szt' || d.rodzaj === 'wg_szer' ? wart : d.rodzaj === 'za_m2' ? wart * m2 : d.rodzaj === 'za_mb' ? wart * szer / 100
      : baza ? baza.cena * wart / 100 : 0;
    kosztDod += katalog;
    dodatki.push({ code: d.code, name: d.name, kwota: klient(katalog) });
  }
  const jedn = bazaKlient == null ? null : zl(bazaKlient + dodatki.reduce((s, d) => s + d.kwota, 0));
  const reczna = !!wprost;
  const cena_jedn = wprost ? wprost.cena_jedn : jedn == null ? null : naNetto(jedn);
  const razem_brutto = wprost ? wprost.razem_brutto : p.klient_brutto && jedn != null ? zl(jedn * ilosc) : null;
  if (reczna) uwagi.splice(0);
  const razem = wprost ? wprost.razem : razem_brutto != null ? naNetto(razem_brutto) : cena_jedn == null ? null : zl(cena_jedn * ilosc);
  // napędy osobno; reszta = cena pozycji minus napędy (przy cenach brutto co do grosza zgadza się brutto)
  const napedy = reczna || jedn == null ? [] : dodatki.filter(d => dost.find(z => z.code === d.code)?.wybor === 'naped').map(d => {
    const br = p.klient_brutto ? zl(d.kwota * ilosc) : null;
    return { code: d.code, name: d.name, cena_jedn: naNetto(d.kwota), razem: naNetto(br ?? zl(d.kwota * ilosc)), razem_brutto: br, vat };
  });
  const minus = (calosc: number, pole: (n: Kwoty) => number) => zl(napedy.reduce((s, n) => s - pole(n), calosc));
  const bez_napedu = napedy.length ? {
    cena_jedn: naNetto(minus(jedn!, n => p.klient_brutto ? n.razem_brutto! / ilosc : n.cena_jedn)), razem: razem_brutto == null ? minus(razem!, n => n.razem) : naNetto(minus(razem_brutto, n => n.razem_brutto!)),
    razem_brutto: razem_brutto == null ? null : minus(razem_brutto, n => n.razem_brutto!), vat,
  } : undefined;
  return {
    ...w, ...(bez_napedu && { napedy, bez_napedu }), cena_bazowa: bazaKlient == null ? null : naNetto(bazaKlient), dodatki: dodatki.map(d => ({ ...d, kwota: naNetto(d.kwota) })), cena_jedn,
    razem, razem_brutto, reczna,
    zrodlo: reczna ? 'cena ręczna' : baza ? `${p.cennik}: ${t ? `gr. ${t.grupa}, ` : ''}${baza.opis}${baza.reczna ? ' (poprawiona ręcznie)' : ''}` : 'do uzupełnienia',
    koszt: baza && !reczna && !p.ceny_sprzedazy ? zl((baza.cena + kosztDod) * (1 - (p.rabat_pct || 0) / 100) * ilosc) : null,
    uwagi,
  };
}

/** Pozycja bez wymiarów: cena za m² × łączna powierzchnia, napędy według ich liczby. Kwoty liczymy od razu dla całości, nie za sztukę. */
function policzZSum(k: Katalog, p: Produkt, t: Tkanina | null, x: Pozycja, w: WynikPozycji, vat: number): WynikPozycji {
  const uwagi: string[] = [], m2 = zl(w.m2!.liczone * w.ilosc);
  const c = k.komorki.find(z => z.product_id === p.id && z.grupa === (t?.grupa ?? ''));
  if (c?.cena == null) return { ...w, zrodlo: 'do uzupełnienia', uwagi: ['Brak ceny za m² w cenniku.'] };
  const naBrutto = p.klient_brutto ? 1 + (p.vat_cennika || 0) / 100 : 1;
  const klient = (katalog: number) => zl(katalog * naBrutto * (1 + (p.narzut_pct || 0) / 100));
  const kwoty = (cena: number, razem: number, ile: string): Kwoty => p.klient_brutto
    ? { cena_jedn: zl(cena / (1 + vat / 100)), razem: zl(razem / (1 + vat / 100)), razem_brutto: razem, vat, ile } : { cena_jedn: cena, razem, razem_brutto: null, vat, ile };
  const dodatki: WynikPozycji['dodatki'] = [], napedy: NonNullable<WynikPozycji['napedy']> = [];
  let koszt = c.cena * m2, bezNapedow = zl(klient(c.cena) * m2), sumaNapedow = 0;
  for (const code of x.dodatki ?? []) {
    const d = dodatkiDla(k, p).find(z => z.code.toLowerCase() === code.toLowerCase());
    if (!d) { uwagi.push(`Nieznany dodatek „${code}” (pominięty).`); continue; }
    if (d.rodzaj === 'wg_szer' || d.rodzaj === 'za_mb') { uwagi.push(`Dodatek „${d.name}” policzę dopiero z wymiarów okien.`); continue; }
    if (d.wartosc == null) { uwagi.push(`Dodatek „${d.name}” bez ceny.`); continue; }
    const naped = d.wybor === 'naped', szt = naped ? x.napedow || w.ilosc : w.ilosc;
    if (naped && !x.napedow) uwagi.push('Nie znam liczby napędów, liczę po jednym na okno.');
    const razy = d.rodzaj === 'za_szt' ? szt : d.rodzaj === 'za_m2' ? x.razem_m2! : c.cena * m2 / 100;
    const razem = zl(klient(d.wartosc) * razy);
    koszt += d.wartosc * razy;
    const kw = kwoty(klient(d.wartosc), razem, `${szt} szt.`);
    dodatki.push({ code: d.code, name: d.name, kwota: kw.razem });
    if (naped) { napedy.push({ code: d.code, name: d.name, ...kw }); sumaNapedow = zl(sumaNapedow + razem); }
    else bezNapedow = zl(bezNapedow + razem);
  }
  const reszta = dodatki.length > napedy.length ? kwoty(bezNapedow, bezNapedow, '1 kpl.') : kwoty(klient(c.cena), bezNapedow, m2Pl(m2));
  const calosc = zl(bezNapedow + sumaNapedow);
  return {
    ...w, ...(napedy.length ? { ...kwoty(calosc, calosc, '1 kpl.'), napedy, bez_napedu: reszta } : reszta), dodatki, uwagi,
    cena_bazowa: kwoty(klient(c.cena), 0, '').cena_jedn, zrodlo: `${p.cennik}: ${t ? `gr. ${t.grupa}, ` : ''}${kwota(c.cena)}/m² × ${m2Pl(m2)}${c.reczna ? ' (poprawiona ręcznie)' : ''}`,
    koszt: p.ceny_sprzedazy ? null : zl(koszt * (1 - (p.rabat_pct || 0) / 100)),
  };
}

export function policzOferte(k: Katalog, o: OfertaWejscie): Wyliczenie {
  const vatOferty = o.vat_pct ?? 8;
  const pozycje = o.pozycje.map((x, i) => policzPozycje(k, x, i + 1, vatOferty, !!o.klient?.firma, o.vat_reczny ?? null));
  const braki: string[] = [];
  if (!o.bez_klienta && !o.klient?.imie_nazwisko && !o.klient?.telefon) braki.push('Dla kogo ta oferta (imię i nazwisko albo telefon klienta)?');
  if (!o.pozycje.length) braki.push('Co wyceniamy? Podaj produkt, wymiary i ilość.');
  for (const p of pozycje) braki.push(...p.braki);
  // montaż w narzucie albo liczony procentem jest zawsze, więc nie ma o co pytać; pytanie dotyczy tylko montażu za sztukę
  const produkty = o.pozycje.map(x => znajdzProdukt(k, x.produkt));
  type Rodzaj = 'w_cenie' | 'procent' | 'za_sztuke';
  const rodzaj = (p: Produkt | null): Rodzaj => p?.montaz_w_cenie ? 'w_cenie' : p?.montaz_pct ? 'procent' : 'za_sztuke';
  if (o.montaz == null && (!produkty.length || produkty.some(p => rodzaj(p) === 'za_sztuke'))) braki.push('Czy oferta ma być z montażem?');

  // montaż liczymy od sztuk do zamontowania: pilot czy zasilacz to nie kolejne okno
  const sztuki = (r: Rodzaj) => pozycje.reduce((s, p, i) => s + (produkty[i]?.tryb === 'szt' || rodzaj(produkty[i]) !== r ? 0 : p.ilosc), 0);
  const montaz_w_cenie = o.montaz === false ? 0 : sztuki('w_cenie');
  // montaż ma stawkę VAT produktu, do którego należy, więc liczymy go osobno dla każdej stawki
  const stawkiPozycji = [...new Set(pozycje.map(p => p.vat!))].sort((a, b) => a - b);
  const montaze = new Map(stawkiPozycji.map(s => [s, policzMontaz(s)]));
  const montaz = zlaczMontaze([...montaze].flatMap(([vat, m]) => m ? [{ vat, m }] : []));
  function policzMontaz(vat: number): Montaz | null {
    const nalezy = pozycje.flatMap((p, i) => p.vat === vat && produkty[i]?.tryb !== 'szt' ? [{ p, r: rodzaj(produkty[i]), pct: produkty[i]?.montaz_pct ?? 0 }] : []);
    const procentowe = nalezy.filter(x => x.r === 'procent');
    const ile = (z: typeof nalezy) => z.reduce((s, x) => s + x.p.ilosc, 0);
    const szt = o.montaz ? ile(nalezy.filter(x => x.r === 'za_sztuke')) : 0, sztPct = ile(procentowe);
    const cena = montazUsluga(k)?.wartosc ?? null;
    const zaSztuki = zl((cena ?? 0) * szt);
    if (!sztPct) return szt ? { ilosc: szt, cena, razem: zaSztuki } : null;
    // procent od ceny brutto pozycji (z napędem i dodatkami), żeby klient widział równe kwoty
    const razem_brutto = zl(brutto({ razem: zaSztuki }, vat) + procentowe.reduce((s, { p, pct }) => s + zl(brutto(p, vat) * pct / 100), 0));
    return { ilosc: szt + sztPct, cena: null, razem: zl(razem_brutto / (1 + vat / 100)), razem_brutto, pct: [...new Set(procentowe.map(x => x.pct))] };
  }
  function zlaczMontaze(m: { vat: number; m: Montaz }[]): Montaz | null {
    if (!m.length) return null;
    if (m.length === 1) return m[0].vat === vatOferty || m[0].m.razem_brutto != null ? m[0].m : { ...m[0].m, razem_brutto: brutto(m[0].m, m[0].vat) };
    const suma = (f: (x: typeof m[number]) => number) => zl(m.reduce((s, x) => s + f(x), 0));
    const pct = [...new Set(m.flatMap(x => x.m.pct ?? []))];
    return { ilosc: suma(x => x.m.ilosc), cena: pct.length ? null : m[0].m.cena, razem: suma(x => x.m.razem), razem_brutto: suma(x => brutto(x.m, x.vat)), ...(pct.length && { pct }) };
  }
  const grupy = stawkiPozycji.map(stawka => {
    const poz = pozycje.filter(p => p.vat === stawka), m = montaze.get(stawka) ?? null;
    const mnoznik = 1 + stawka / 100;
    let przed = zl(poz.reduce((s, p) => s + (p.razem ?? 0), 0) + (m?.razem ?? 0));
    let rabat = zl(przed * (o.rabat_pct || 0) / 100);
    let netto = zl(przed - rabat);
    let vat = zl(netto * stawka / 100);
    let przedBrutto = zl(przed * mnoznik);
    if (poz.some(p => p.razem_brutto != null)) {
      // liczymy od brutto, żeby klient zapłacił co do grosza cenę z cennika + narzut
      przedBrutto = zl(poz.reduce((s, p) => s + brutto(p, stawka), 0) + (m ? brutto(m, stawka) : 0));
      const doZaplaty = zl(przedBrutto * (1 - (o.rabat_pct || 0) / 100));
      netto = zl(doZaplaty / mnoznik);
      vat = zl(doZaplaty - netto);
      if (o.rabat_pct) rabat = zl(przed - netto); else przed = netto;
    }
    return { stawka, przed, rabat, netto, vat, brutto: zl(netto + vat), przedBrutto };
  });
  // rabat kwotowy: dzielony na stawki VAT proporcjonalnie, końcówka groszy trafia do ostatniej
  const doRabatu = grupy.filter(g => g.brutto > 0), sumaBrutto = zl(doRabatu.reduce((s, g) => s + g.brutto, 0));
  const rabatZl = Math.min(Math.max(0, o.rabat_zl ?? 0), sumaBrutto);
  let zostalo = rabatZl;
  if (rabatZl) doRabatu.forEach((g, i) => {
    const czesc = i === doRabatu.length - 1 ? zostalo : zl(rabatZl * g.brutto / sumaBrutto);
    zostalo = zl(zostalo - czesc);
    g.brutto = zl(g.brutto - czesc);
    g.netto = zl(g.brutto / (1 + g.stawka / 100));
    g.vat = zl(g.brutto - g.netto);
    g.rabat = zl(g.przed - g.netto);
  });
  const razem = (pole: 'przed' | 'rabat' | 'netto' | 'vat' | 'brutto' | 'przedBrutto') => zl(grupy.reduce((s, g) => s + g[pole], 0));
  const netto = razem('netto');
  const koszty = pozycje.map(p => p.koszt);
  const koszt = koszty.every(c => c != null) && koszty.length ? zl(koszty.reduce((s, c) => s + c!, 0)) : null;
  return {
    pozycje, montaz, montaz_w_cenie, m2: sumaM2(pozycje), netto_przed_rabatem: razem('przed'), rabat: razem('rabat'), netto, vat: razem('vat'), brutto: razem('brutto'),
    stawki: grupy.filter(g => g.przed > 0).map(({ stawka, netto, vat, brutto }) => ({ stawka, netto, vat, brutto })), rabat_brutto: zl(razem('przedBrutto') - razem('brutto')),
    ...(pozycje.some(p => p.z_sum) && { z_sum: true }),
    ma_naped: o.pozycje.some((x, i) => maNaped(k, produkty[i], x)),
    vat_wg_klienta: o.vat_reczny == null && produkty.some(p => stawkaPozycji(p, true, vatOferty) !== stawkaPozycji(p, false, vatOferty)),
    koszt, marza: koszt == null ? null : zl(netto - (montaz?.razem ?? 0) - koszt),
    do_uzupelnienia: pozycje.filter(p => p.razem == null).length,
    braki, kompletna: braki.length === 0,
  };
}

/** Napęd z cennika (dodatek) albo produkt spoza cennika, który ma go w nazwie. Sam pilot czy zasilacz to nie silnik. */
function maNaped(k: Katalog, p: Produkt | null, x: Pozycja) {
  const slowo = /nap[eę]d|silnik/i;
  if (!p) return (slowo.test(x.produkt ?? '') || /elektryczn/i.test(x.produkt ?? '')) && !/pilot|zasilacz|centralk/i.test(x.produkt ?? '');
  return dodatkiDla(k, p).some(d => (d.wybor === 'naped' || slowo.test(d.code) || slowo.test(d.name)) && x.dodatki?.some(c => c.toLowerCase() === d.code.toLowerCase()));
}

/** Gwarancje, które pasują do tej oferty: na silniki tylko z napędem, na montaż tylko z montażem. */
export const dobierzGwarancje = (w: Pick<Wyliczenie, 'montaz' | 'montaz_w_cenie' | 'ma_naped'>, lista: Gwarancja[]) =>
  lista.filter(g => g.kiedy === 'naped' ? w.ma_naped : g.kiedy === 'montaz' ? !!w.montaz || w.montaz_w_cenie > 0 : true);
/** „1 rok”, „2 lata”, „5 lat”. */
export const ileLat = (n: number) => `${n} ${n === 1 ? 'rok' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'lata' : 'lat'}`;
/** „Gwarancja: silniki elektryczne 5 lat, montaż 2 lata”; null = nie ma o czym pisać. */
export const opisGwarancji = (w: { gwarancje?: Gwarancja[] }) => w.gwarancje?.length ? `Gwarancja: ${w.gwarancje.map(g => `${g.nazwa} ${ileLat(g.lata)}`).join(', ')}` : null;

function sumaM2(pozycje: WynikPozycji[]) {
  const z = pozycje.filter(p => p.m2);
  const suma = (pole: 'liczone' | 'z_wymiarow') => zl(z.reduce((s, p) => s + p.m2![pole] * p.ilosc, 0));
  return z.length ? { liczone: suma('liczone'), z_wymiarow: suma('z_wymiarow') } : null;
}
/** Ostrzeżenie przy wycenie z łącznej powierzchni: dla szefa i dla klienta. */
export const Z_SUM_SZEF = 'Wycena z samych sum, bez wymiarów okien. Podaj szerokość i wysokość każdego okna, a policzę dokładnie.';
export const Z_SUM_KLIENT = 'Wycena wstępna z łącznej powierzchni, bez wymiarów poszczególnych okien. Ostateczna cena po pomiarze.';
/** Do czego odnosi się cena jednostkowa: sztuki pozycji albo (wycena z sum) m² i liczba napędów. */
export const ileRazy = (kw: { ile?: string }, ilosc: number) => kw.ile ?? `${ilosc} szt.`;
const m2Pl = (n: number) => `${n.toFixed(2).replace('.', ',')} m²`;
/** „Łączna powierzchnia: 6,00 m²”; gdy małe sztuki liczymy według minimum, pokazujemy obie liczby. */
export const opisM2 = (w: { m2?: Wyliczenie['m2']; z_sum?: boolean }) => !w.m2 ? null
  : zl(w.m2.liczone) === zl(w.m2.z_wymiarow) ? `Łączna powierzchnia: ${m2Pl(w.m2.liczone)}` : `Łączna powierzchnia do wyceny: ${m2Pl(w.m2.liczone)} (${w.z_sum ? 'podane' : 'z wymiarów'} ${m2Pl(w.m2.z_wymiarow)})`;
/** Powierzchnia jednej pozycji: „3,00 m² × 2 szt.” albo „1,00 m², liczone jako 1,50 m²”. */
export const opisM2Pozycji = (p: Pick<WynikPozycji, 'm2' | 'ilosc' | 'z_sum'>) => !p.m2 ? null
  : p.z_sum ? opisM2({ m2: { liczone: p.m2.liczone * p.ilosc, z_wymiarow: p.z_sum.m2 }, z_sum: true })!.replace(/^Łączna powierzchnia:?( do wyceny:)?/, (_, do_) => do_ ? 'do wyceny' : 'łącznie')
  : `${m2Pl(p.m2.z_wymiarow)}${p.m2.liczone > p.m2.z_wymiarow ? `, liczone jako ${m2Pl(p.m2.liczone)}` : ''}${p.ilosc > 1 ? ` × ${p.ilosc} szt.` : ''}`;
/** Dodatki bez napędów wypisanych osobno. */
export const inneDodatki = <D extends { code: string }>(p: { dodatki: D[]; napedy?: { code: string }[] }) => p.dodatki.filter(d => !p.napedy?.some(n => n.code === d.code));

/** Jak policzono montaż, bez kwoty łącznej: „2 szt × 60,00 zł” albo „2 szt (20% ceny)”. */
export const opisMontazu = (m: Montaz) => `${m.ilosc} szt${m.pct ? m.pct.length === 1 ? ` (${m.pct[0]}% ceny)` : '' : ` × ${kwota(m.cena)}`}`;

/** Kwota brutto pozycji (albo montażu) dla klienta. vatOferty: gdy pozycja nie ma własnej stawki. */
export const brutto = (p: { razem: number | null; razem_brutto?: number | null; vat?: number }, vatOferty: number) => p.razem_brutto ?? zl((p.razem ?? 0) * (1 + (p.vat ?? vatOferty) / 100));

/** Sumy według stawek VAT. Starsze zapisane wyliczenia mają jedną stawkę: z oferty. */
export const stawkiVat = (w: { stawki?: StawkaVat[]; netto: number; vat: number; brutto: number }, vatOferty: number): StawkaVat[] =>
  w.stawki?.length ? w.stawki : [{ stawka: vatOferty, netto: w.netto, vat: w.vat, brutto: w.brutto }];

/** „Rabat 5%”, „Rabat” (kwotowy) albo „Rabat 5% + 200,00 zł”; null = bez rabatu. Kwotę dopisuje ten, kto pokazuje. */
export const opisRabatu = (o: { rabat_pct?: number | null; rabat_zl?: number | null }) => {
  const pct = Number(o.rabat_pct) || 0, kw = Number(o.rabat_zl) || 0;
  return pct && kw ? `Rabat ${pct}% + ${kwota(kw)}` : pct ? `Rabat ${pct}%` : kw ? 'Rabat' : null;
};

/** Dopisek do oferty, gdy montaż jest w cenie produktów; null = nie ma o czym pisać. Starsze zapisane wyliczenia nie mają tego pola. */
export const montazWCenie = (w: { montaz?: unknown; montaz_w_cenie?: number }) =>
  !w.montaz_w_cenie ? null : w.montaz ? `Montaż pozostałych (${w.montaz_w_cenie} szt.) w cenie` : 'Montaż w cenie';

/** Normalizacja numeru telefonu do szukania: same cyfry, ostatnie 9. */
export const telNorm = (t: string | null | undefined) => String(t ?? '').replace(/\D/g, '').slice(-9);
