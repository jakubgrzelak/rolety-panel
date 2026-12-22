// Zmiana ustawień firmy z bota („od teraz montaż 25%”). Dotyczy wszystkich kolejnych ofert, więc bot pokazuje stan przed i po, a szef potwierdza.
// Zmiany w jednej ofercie (rabat, cena, VAT, ważność) idą zwykłą drogą przez szkic oferty, nie tędy.
import { pool, q, type Tx } from './db.ts';
import { getSettings, saveSettings, UserError, type Settings } from './service.ts';
import { ustawCeneReczna, ustawCennik, ustawDodatek, wczytajKatalog } from './cennik.ts';
import { ileLat, kwota, podobneProdukty, zl, znajdzProdukt, type Gwarancja, type Katalog } from './wycena.ts';
import type { Zmiana } from './dopasuj.ts';

export const USTAWIENIA = ['vat', 'narzut', 'rabat_dostawcy', 'montaz_procent', 'montaz_za_sztuke', 'cena', 'waznosc_oferty', 'gwarancja', 'stopka_oferty', 'telefon_firmy', 'adres_firmy', 'nazwa_firmy'] as const;
export interface Ustawienie { co: string | null; czego: string | null; wartosc: string | null }
/** Gotowa do wykonania zmiana: AI wskazało, co i na ile, a kod dopasował to do rekordów w bazie. */
export type Krok =
  | { typ: 'cennik'; id: string; pole: 'narzut_pct' | 'rabat_pct' | 'montaz_pct' | 'vat_osoba' | 'vat_firma'; wartosc: number }
  | { typ: 'dodatek'; id: string; wartosc: number }
  | { typ: 'komorka'; id: string; wartosc: number }
  | { typ: 'gwarancja'; nazwa: string; lata: number }
  | { typ: 'firma'; pole: 'oferta_wazna_dni' | 'oferta_stopka' | 'phone' | 'address' | 'firm_name'; wartosc: string | number };
export type PlanUstawienia = { pytanie: string } | { pytanie?: undefined; kroki: Krok[]; zmiany: Zmiana[] };

type Lista = { id: string; supplier: string; name: string; narzut_pct: number; rabat_pct: number; montaz_pct: number | null; montaz_w_cenie: boolean; ceny_sprzedazy: boolean; vat_osoba: number | null; vat_firma: number | null };
const STAWKI = [0, 5, 8, 23];

/** „25%”, „25,5”, „520 zł” → liczba. */
export function liczbaZ(t: string | null): number | null {
  const m = String(t ?? '').replace(/(\d)[\s\u00a0](?=\d{3}(?!\d))/g, '$1').match(/-?\d+(?:[.,]\d+)?/);
  return m ? Number(m[0].replace(',', '.')) : null;
}
const nazwa = (l: Lista) => l.supplier === 'Cennik własny' ? l.name : `${l.supplier}: ${l.name}`;
const proc = (n: number | null) => n == null ? 'brak' : `${String(n).replace('.', ',')}%`;

/** Których cenników dotyczy „rolety zewnętrzne”, „Kallipso”, „wszystko” albo kod produktu. */
export function ktoreCenniki(listy: Lista[], k: Katalog, czego: string | null): Lista[] {
  const t = (czego ?? '').toLowerCase().trim();
  if (!t) return listy.length === 1 ? listy : [];
  if (/^wszystk|^całość|^wszędzie/.test(t)) return listy;
  const dostawca = listy.filter(l => l.supplier.toLowerCase() === t || t.split(/\s+/).includes(l.supplier.toLowerCase()));
  const p = znajdzProdukt(k, t);
  const prod = new Set((p ? [p] : podobneProdukty(k, t)).map(x => x.price_list_id));
  const poProdukcie = listy.filter(l => prod.has(l.id));
  const oba = poProdukcie.filter(l => dostawca.includes(l));
  return oba.length ? oba : poProdukcie.length ? poProdukcie : dostawca;
}

/** „na silniki”, „na napęd”, „montażu” → pozycja z listy gwarancji firmy. */
export function ktoraGwarancja(lista: Gwarancja[], czego: string | null): Gwarancja | null {
  const t = (czego ?? '').toLowerCase().trim();
  if (!t) return lista.length === 1 ? lista[0] : null;
  const rdzen = (s: string) => s.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 3).map(w => w.slice(0, 5));
  const slowa = rdzen(t);
  let pasuje = lista.filter(g => g.nazwa.toLowerCase() === t);
  if (!pasuje.length) pasuje = lista.filter(g => rdzen(g.nazwa).some(w => slowa.includes(w)));
  if (!pasuje.length) pasuje = lista.filter(g => g.kiedy === 'naped' ? /nap[ęe]d|silni/.test(t) : g.kiedy === 'montaz' && /monta/.test(t));
  return pasuje.length === 1 ? pasuje[0] : null;
}

export async function przygotujUstawienie(orgId: string, u: Ustawienie, firma: boolean | null): Promise<PlanUstawienia> {
  if (!u.co) return { pytanie: 'Które ustawienie firmy zmienić? Mogę zmienić VAT, narzut, ceny rolet zewnętrznych i napędów, montaż, ważność oferty, gwarancję, dopisek na ofercie i dane firmy.' };
  if (!u.wartosc && u.co !== 'stopka_oferty') return { pytanie: 'Na jaką wartość zmienić?' };
  const n = liczbaZ(u.wartosc);
  const tekstowe = { stopka_oferty: ['oferta_stopka', 'Dopisek na każdej ofercie'], telefon_firmy: ['phone', 'Telefon firmy na ofercie'], adres_firmy: ['address', 'Adres firmy na ofercie'], nazwa_firmy: ['firm_name', 'Nazwa firmy na ofercie'] } as const;
  if (Object.hasOwn(tekstowe, u.co)) {
    const [pole, co] = tekstowe[u.co as keyof typeof tekstowe];
    const s = await getSettings(pool, orgId), po = (u.wartosc ?? '').trim();
    return { kroki: [{ typ: 'firma', pole, wartosc: po }], zmiany: [{ co, przed: s[pole], po }] };
  }
  if (n == null || n < 0) return { pytanie: 'Nie rozumiem tej wartości. Podaj samą liczbę, np. „25”.' };
  if (u.co === 'waznosc_oferty') {
    if (n < 1 || n > 90 || !Number.isInteger(n)) throw new UserError('Oferta może być ważna od 1 do 90 dni.');
    const s = await getSettings(pool, orgId);
    return { kroki: [{ typ: 'firma', pole: 'oferta_wazna_dni', wartosc: n }], zmiany: [{ co: 'Ważność ofert', przed: `${s.oferta_wazna_dni} dni`, po: `${n} dni` }] };
  }
  if (u.co === 'gwarancja') {
    if (n < 1 || n > 50 || !Number.isInteger(n)) throw new UserError('Gwarancja może trwać od 1 do 50 lat. Usuniesz ją w panelu, w Ustawieniach.');
    const { gwarancje } = await getSettings(pool, orgId), g = ktoraGwarancja(gwarancje, u.czego);
    if (!g) return { pytanie: gwarancje.length ? `Której gwarancji to dotyczy: ${gwarancje.map(x => x.nazwa).join('; ')}? Nową dodasz w panelu, w Ustawieniach.` : 'Nie ma jeszcze żadnej gwarancji. Dodaj ją w panelu, w Ustawieniach.' };
    return { kroki: [{ typ: 'gwarancja', nazwa: g.nazwa, lata: n }], zmiany: [{ co: `Gwarancja na ofercie, ${g.nazwa}`, przed: ileLat(g.lata), po: ileLat(n) }] };
  }
  if (u.co === 'montaz_za_sztuke') {
    const [e] = await q<{ id: string; w: number | null }>(`select id, coalesce(wartosc_reczna, wartosc)::float as w from extras where org_id = $1 and usluga and code = 'montaz'`, [orgId]);
    if (!e) throw new UserError('W cenniku nie ma jeszcze ceny montażu za sztukę. Dodaj cennik w panelu.');
    return { kroki: [{ typ: 'dodatek', id: e.id, wartosc: n }], zmiany: [{ co: 'Montaż za sztukę, netto (nie dotyczy produktów z montażem w cenie ani liczonym procentem)', przed: kwota(e.w), po: kwota(n) }] };
  }

  const listy = await q<Lista>(`select id, supplier, name, narzut_pct::float, rabat_pct::float, montaz_pct::float, montaz_w_cenie, ceny_sprzedazy, vat_osoba::float, vat_firma::float
                                from price_lists where org_id = $1 and active order by created_at`, [orgId]);
  if (!listy.length) throw new UserError('Nie ma włączonego cennika.');
  const k = await wczytajKatalog(orgId, pool, []);
  if (u.co === 'cena') return cena(orgId, listy, k, u.czego, n);

  const pasuje: Record<string, (l: Lista) => boolean> = { vat: () => true, narzut: l => !l.ceny_sprzedazy, rabat_dostawcy: l => !l.ceny_sprzedazy, montaz_procent: l => !l.montaz_w_cenie };
  const mozliwe = pasuje[u.co] ? listy.filter(pasuje[u.co]) : [];
  if (!mozliwe.length) throw new UserError('Tego ustawienia nie ma w Twoich cennikach.');
  const wybrane = ktoreCenniki(mozliwe, k, u.czego);
  if (!wybrane.length) {
    const inne = ktoreCenniki(listy, k, u.czego);
    if (inne.length && u.co === 'montaz_procent') throw new UserError(`${nazwa(inne[0])}: montaż jest już wliczony w narzut, więc nie ma osobnej stawki.`);
    if (inne.length) throw new UserError(`${nazwa(inne[0])}: to Twoje ceny końcowe, bez narzutu. Mogę zmienić samą cenę, np. „rolety zewnętrzne standard od teraz 420 zł za metr”.`);
    return { pytanie: `Którego cennika to dotyczy: ${mozliwe.map(nazwa).join('; ')}? Możesz też napisać „wszystkie”.` };
  }
  if (u.co === 'vat') {
    if (!STAWKI.includes(n)) throw new UserError('Stawka VAT może wynosić 0, 5, 8 albo 23%.');
    const pola = firma == null ? ['vat_osoba', 'vat_firma'] as const : firma ? ['vat_firma'] as const : ['vat_osoba'] as const;
    const x = wybrane.flatMap(l => pola.map(pole => ({ l, pole })));
    return { kroki: x.map(({ l, pole }) => ({ typ: 'cennik', id: l.id, pole, wartosc: n })), zmiany: x.map(({ l, pole }) => ({ co: `VAT, ${nazwa(l)}, ${pole === 'vat_firma' ? 'firmy' : 'osoby prywatne'}`, przed: proc(l[pole]), po: proc(n) })) };
  }
  if (n > (u.co === 'narzut' ? 300 : 100)) throw new UserError(`${proc(n)} to za dużo. Sprawdź, czy to na pewno procent.`);
  if (u.co === 'montaz_procent' && n < 1) throw new UserError('Montaż musi mieć co najmniej 1%. Darmowy montaż w jednej ofercie zrobisz rabatem.');
  const [pole, co] = ({ narzut: ['narzut_pct', 'Narzut'], rabat_dostawcy: ['rabat_pct', 'Twój rabat u dostawcy (tylko do marży)'], montaz_procent: ['montaz_pct', 'Montaż, procent ceny'] } as const)[u.co as 'narzut'];
  return { kroki: wybrane.map(l => ({ typ: 'cennik', id: l.id, pole, wartosc: n })), zmiany: wybrane.map(l => ({ co: `${co}, ${nazwa(l)}`, przed: proc(l[pole]), po: proc(n) })) };
}

/** Cena we własnym cenniku: napęd (dodatek) albo metr kwadratowy w danym kolorze. Cenniki dostawców zmienia się w panelu. */
async function cena(orgId: string, listy: Lista[], k: Katalog, czego: string | null, n: number): Promise<PlanUstawienia> {
  const wlasne = listy.filter(l => l.ceny_sprzedazy).map(l => l.id);
  const t = (czego ?? '').toLowerCase().trim();
  const produkty = k.produkty.filter(p => wlasne.includes(p.price_list_id));
  const napedy = k.dodatki.filter(d => produkty.some(p => p.id === d.product_id)), kolory = k.tkaniny.filter(f => wlasne.includes(f.price_list_id));
  if (!napedy.length && !kolory.length) throw new UserError('Ceny z cennika dostawcy zmienisz w panelu, w zakładce Cennik. W jednej ofercie mogę wpisać dowolną cenę: powiedz np. „za tę żaluzję 500 zł”.');
  if (n <= 0) throw new UserError('Cena musi być większa od zera.');
  const kody = t.split(/[\s,/+]+/);
  const nap = napedy.filter(d => kody.includes(d.code.toLowerCase()) || d.name.toLowerCase() === t);
  if (nap.length === 1) {
    const [e] = await q<{ id: string; w: number | null }>(`select id, coalesce(wartosc_reczna, wartosc)::float as w from extras where org_id = $1 and product_id = $2 and code = $3`, [orgId, nap[0].product_id, nap[0].code]);
    return { kroki: [{ typ: 'dodatek', id: e.id, wartosc: zl(n) }], zmiany: [{ co: `${nap[0].name}, brutto za sztukę`, przed: kwota(e.w), po: kwota(n) }] };
  }
  const kol = kolory.filter(f => kody.includes(f.code.toLowerCase()) || f.name.toLowerCase() === t);
  if (kol.length === 1) {
    const kom = await q<{ id: string; w: number | null; name: string }>(`select c.id, coalesce(c.cena_reczna, c.cena)::float as w, p.name from price_cells c join products p on p.id = c.product_id
        where c.org_id = $1 and p.price_list_id = $2 and p.tryb = 'm2' and c.grupa = $3 and p.code = any($4)`, [orgId, kol[0].price_list_id, kol[0].grupa, kol[0].products]);
    if (kom.length) return { kroki: kom.map(c => ({ typ: 'komorka', id: c.id, wartosc: zl(n) })), zmiany: kom.map(c => ({ co: `${c.name}, kolor ${kol[0].name.toLowerCase()}, brutto za m²`, przed: kwota(c.w), po: kwota(n) })) };
  }
  if (znajdzProdukt(k, t) && !produkty.some(p => p.code.toLowerCase() === t)) throw new UserError('Ceny z cennika dostawcy zmienisz w panelu, w zakładce Cennik. W jednej ofercie mogę wpisać dowolną cenę: powiedz np. „za tę żaluzję 500 zł”.');
  return { pytanie: `Czego cenę zmienić? Mogę: ${[...kolory.map(f => `${produkty.find(p => f.products.includes(p.code))?.name.toLowerCase() ?? ''} ${f.name.toLowerCase()} (za m²)`), ...napedy.map(d => d.name.toLowerCase())].join('; ')}.` };
}

export async function wykonajUstawienie(c: Tx, orgId: string, actor: string, kroki: Krok[]) {
  for (const x of kroki) {
    if (x.typ === 'cennik') await ustawCennik(orgId, actor, x.id, { [x.pole]: x.wartosc }, c);
    else if (x.typ === 'dodatek') await ustawDodatek(orgId, actor, x.id, x.wartosc, c);
    else if (x.typ === 'komorka') await ustawCeneReczna(orgId, actor, x.id, x.wartosc, c);
    else if (x.typ === 'gwarancja') {
      const { gwarancje } = await getSettings(c, orgId);
      if (!gwarancje.some(g => g.nazwa === x.nazwa)) throw new UserError(`Gwarancji „${x.nazwa}” nie ma już w ustawieniach.`);
      await saveSettings(orgId, actor, { gwarancje: gwarancje.map(g => g.nazwa === x.nazwa ? { ...g, lata: x.lata } : g) }, c);
    }
    else await saveSettings(orgId, actor, { [x.pole]: x.wartosc } as Partial<Settings>, c);
  }
}
