// Liczenie ceny z cennika. Czyste funkcje (bez bazy), żeby dało się je łatwo testować.
// Zasada: cenę zawsze liczy ten kod. AI tylko rozumie wiadomość i wskazuje produkt, tkaninę i wymiary.

export interface Produkt {
  id: string; code: string; name: string; category: string; tryb: 'siatka' | 'm2'; min_m2: number | null;
  min_w: number | null; max_w: number | null; min_h: number | null; max_h: number | null;
  price_list_id: string; cennik: string; narzut_pct: number; rabat_pct: number; grupy: string[];
}
export interface Tkanina { code: string; name: string; grupa: string; products: string[]; price_list_id: string }
export interface Komorka { product_id: string; grupa: string; szer_do: number; wys_do: number; cena: number | null; reczna: boolean }
export interface Dodatek { code: string; name: string; rodzaj: 'za_szt' | 'procent' | 'za_m2' | 'za_mb'; wartosc: number | null; product_id: string | null; price_list_id: string | null; usluga: boolean }
export interface Katalog { produkty: Produkt[]; tkaniny: Tkanina[]; komorki: Komorka[]; dodatki: Dodatek[] }

export interface Pozycja {
  pomieszczenie: string | null; produkt: string | null; tkanina: string | null;
  szer_cm: number | null; wys_cm: number | null; ilosc: number | null;
  dodatki: string[]; uwagi: string | null; cena_reczna?: number | null;
}
export interface OfertaWejscie { pozycje: Pozycja[]; montaz: boolean | null; rabat_pct: number; vat_pct: number; klient: { imie_nazwisko?: string | null; telefon?: string | null; adres?: string | null } }

export interface WynikPozycji {
  nazwa: string; opis: string; ilosc: number;
  cena_bazowa: number | null;               // z cennika (po narzucie), za sztukę
  dodatki: { code: string; name: string; kwota: number }[];
  cena_jedn: number | null; razem: number | null;
  zrodlo: string;                           // skąd cena, po ludzku
  reczna: boolean;
  koszt: number | null;                     // nasz koszt zakupu (po rabacie u dostawcy), razem
  braki: string[];                          // czego brakuje (blokuje)
  uwagi: string[];                          // ostrzeżenia (nie blokują, np. cena do uzupełnienia)
}
export interface Wyliczenie {
  pozycje: WynikPozycji[];
  montaz: { ilosc: number; cena: number | null; razem: number } | null;
  netto_przed_rabatem: number; rabat: number; netto: number; vat: number; brutto: number;
  koszt: number | null; marza: number | null;
  do_uzupelnienia: number;                  // ile pozycji bez ceny
  braki: string[];                          // pytania w kolejności, pierwsze = najważniejsze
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

/** Cena z siatki: najmniejszy próg szerokości ≥ szer i najmniejszy próg wysokości ≥ wys. */
export function cenaZSiatki(k: Katalog, p: Produkt, grupa: string, szer: number, wys: number) {
  const cells = k.komorki.filter(c => c.product_id === p.id && c.grupa === grupa);
  if (p.tryb === 'm2') {
    const c = cells[0];
    if (!c || c.cena == null) return null;
    const m2 = Math.max((szer * wys) / 1e4, p.min_m2 ?? 0);
    return { cena: zl(c.cena * m2), reczna: c.reczna, opis: `${kwota(c.cena)}/m² × ${m2.toFixed(2).replace('.', ',')} m²` };
  }
  const sz = [...new Set(cells.map(c => c.szer_do))].sort((a, b) => a - b).find(s => s >= szer);
  const wy = [...new Set(cells.map(c => c.wys_do))].sort((a, b) => a - b).find(h => h >= wys);
  if (sz == null || wy == null) return null;
  const c = cells.find(x => x.szer_do === sz && x.wys_do === wy);
  if (!c || c.cena == null) return null;
  return { cena: c.cena, reczna: c.reczna, opis: `siatka do ${sz}×${wy} cm` };
}

const DODATKI_PRODUKTU = (k: Katalog, p: Produkt) => k.dodatki.filter(d => !d.usluga && (d.product_id === p.id || (!d.product_id && d.price_list_id === p.price_list_id)));
export const dodatkiDla = DODATKI_PRODUKTU;
export const montazUsluga = (k: Katalog) => k.dodatki.find(d => d.usluga && d.code === 'montaz') ?? null;

export function policzPozycje(k: Katalog, x: Pozycja, nr: number): WynikPozycji {
  const ilosc = Math.max(1, Math.round(x.ilosc ?? 1));
  const gdzie = x.pomieszczenie ? ` (${x.pomieszczenie})` : '';
  const braki: string[] = [], uwagi: string[] = [];
  const p = znajdzProdukt(k, x.produkt);
  const pusty = (nazwa: string): WynikPozycji => ({ nazwa, opis: '', ilosc, cena_bazowa: null, dodatki: [], cena_jedn: x.cena_reczna ?? null,
    razem: x.cena_reczna != null ? zl(x.cena_reczna * ilosc) : null, zrodlo: x.cena_reczna != null ? 'cena ręczna' : 'brak ceny', reczna: x.cena_reczna != null, koszt: null, braki, uwagi });
  if (!p && x.cena_reczna != null && x.produkt) return pusty(x.produkt);   // produkt spoza cennika z ceną wpisaną ręcznie
  if (!p) {
    const lista = k.produkty.slice(0, 8).map(p2 => p2.name.toLowerCase()).join(', ');
    braki.push(x.produkt ? `Pozycja ${nr}${gdzie}: nie mam w cenniku „${x.produkt}”. Który produkt wycenić${lista ? ` (mam: ${lista})` : ''}? Możesz też wpisać cenę ręcznie w panelu.` : `Pozycja ${nr}${gdzie}: jaki produkt${lista ? ` (mam: ${lista})` : ''}?`);
    return pusty(x.produkt ?? `Pozycja ${nr}`);
  }
  if (x.szer_cm == null && x.wys_cm == null) braki.push(`Pozycja ${nr}${gdzie}: jakie wymiary (szerokość × wysokość w cm)?`);
  else if (x.szer_cm == null) braki.push(`Pozycja ${nr}${gdzie}: jaka szerokość (cm)?`);
  else if (x.wys_cm == null) braki.push(`Pozycja ${nr}${gdzie}: jaka wysokość (cm)?`);
  const maGrupy = p.grupy.some(g => g !== '');
  const t = znajdzTkanine(k, p, x.tkanina);
  if (maGrupy && !t) {
    const dost = k.tkaniny.filter(f => f.price_list_id === p.price_list_id && (!f.products.length || f.products.includes(p.code))).map(f => f.name);
    const np = dost.length ? ` (np. ${dost.slice(0, 6).join(', ')})` : '';
    braki.push(x.tkanina ? `Pozycja ${nr}${gdzie}: nie znam tkaniny „${x.tkanina}” dla ${p.name}. Jaka tkanina lub kolor${np}?` : `Pozycja ${nr}${gdzie}: jaka tkanina lub kolor${np}?`);
  }
  const opis = [p.name, t && `tkanina ${t.name}`, x.szer_cm != null && x.wys_cm != null && `${x.szer_cm}×${x.wys_cm} cm`].filter(Boolean).join(', ');
  const w: WynikPozycji = { ...pusty(p.name), nazwa: `${p.name}${gdzie}`, opis };
  if (braki.length) return w;

  const szer = x.szer_cm!, wys = x.wys_cm!;
  if ((p.min_w && szer < p.min_w) || (p.max_w && szer > p.max_w) || (p.min_h && wys < p.min_h) || (p.max_h && wys > p.max_h))
    uwagi.push(`Wymiar ${szer}×${wys} poza zakresem produktu (${p.min_w ?? '?'}–${p.max_w ?? '?'} × ${p.min_h ?? '?'}–${p.max_h ?? '?'} cm).`);
  const baza = uwagi.length ? null : cenaZSiatki(k, p, maGrupy ? t!.grupa : '', szer, wys);
  if (!baza && !uwagi.length) uwagi.push('Brak ceny w cenniku dla tego wymiaru.');

  const narzut = 1 + (p.narzut_pct || 0) / 100;
  const bazaKlient = baza ? zl(baza.cena * narzut) : null;
  const m2 = (szer * wys) / 1e4;
  const dost = DODATKI_PRODUKTU(k, p);
  const dodatki: WynikPozycji['dodatki'] = [];
  let kosztDod = 0;
  for (const code of x.dodatki ?? []) {
    const d = dost.find(z => z.code.toLowerCase() === code.toLowerCase());
    if (!d) { uwagi.push(`Nieznany dodatek „${code}” (pominięty).`); continue; }
    if (d.wartosc == null) { uwagi.push(`Dodatek „${d.name}” bez ceny.`); continue; }
    const katalog = d.rodzaj === 'za_szt' ? d.wartosc : d.rodzaj === 'za_m2' ? d.wartosc * m2 : d.rodzaj === 'za_mb' ? d.wartosc * szer / 100
      : baza ? baza.cena * d.wartosc / 100 : 0;
    kosztDod += katalog;
    dodatki.push({ code: d.code, name: d.name, kwota: zl(katalog * narzut) });
  }
  const jedn = bazaKlient == null ? null : zl(bazaKlient + dodatki.reduce((s, d) => s + d.kwota, 0));
  const reczna = x.cena_reczna != null;
  const cena_jedn = reczna ? x.cena_reczna! : jedn;
  if (reczna) uwagi.splice(0);
  return {
    ...w, cena_bazowa: bazaKlient, dodatki, cena_jedn, razem: cena_jedn == null ? null : zl(cena_jedn * ilosc), reczna,
    zrodlo: reczna ? 'cena ręczna' : baza ? `${p.cennik}: ${t ? `gr. ${t.grupa}, ` : ''}${baza.opis}${baza.reczna ? ' (poprawiona ręcznie)' : ''}` : 'do uzupełnienia',
    koszt: baza && !reczna ? zl((baza.cena + kosztDod) * (1 - (p.rabat_pct || 0) / 100) * ilosc) : null,
    uwagi,
  };
}

export function policzOferte(k: Katalog, o: OfertaWejscie): Wyliczenie {
  const pozycje = o.pozycje.map((x, i) => policzPozycje(k, x, i + 1));
  const braki: string[] = [];
  if (!o.klient?.imie_nazwisko && !o.klient?.telefon) braki.push('Dla kogo ta oferta (imię i nazwisko albo telefon klienta)?');
  if (!o.pozycje.length) braki.push('Co wyceniamy? Podaj produkt, wymiary i ilość.');
  for (const p of pozycje) braki.push(...p.braki);
  if (o.montaz == null && o.pozycje.length) braki.push('Czy oferta ma być z montażem?');

  const szt = pozycje.reduce((s, p) => s + p.ilosc, 0);
  const m = montazUsluga(k);
  const montaz = o.montaz ? { ilosc: szt, cena: m?.wartosc ?? null, razem: zl((m?.wartosc ?? 0) * szt) } : null;
  const przed = zl(pozycje.reduce((s, p) => s + (p.razem ?? 0), 0) + (montaz?.razem ?? 0));
  const rabat = zl(przed * (o.rabat_pct || 0) / 100);
  const netto = zl(przed - rabat);
  const vat = zl(netto * (o.vat_pct ?? 8) / 100);
  const koszty = pozycje.map(p => p.koszt);
  const koszt = koszty.every(c => c != null) && koszty.length ? zl(koszty.reduce((s, c) => s + c!, 0)) : null;
  return {
    pozycje, montaz, netto_przed_rabatem: przed, rabat, netto, vat, brutto: zl(netto + vat),
    koszt, marza: koszt == null ? null : zl(netto - (montaz?.razem ?? 0) - koszt),
    do_uzupelnienia: pozycje.filter(p => p.razem == null).length,
    braki, kompletna: braki.length === 0,
  };
}

/** Normalizacja numeru telefonu do szukania: same cyfry, ostatnie 9. */
export const telNorm = (t: string | null | undefined) => String(t ?? '').replace(/\D/g, '').slice(-9);
