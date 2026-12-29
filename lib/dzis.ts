// „Dziś”: co czeka na szefa albo biuro (jedna osoba, jedno zdanie, jeden krok) i dzisiejsze wyjazdy.
// Czyste funkcje na danych z /api/panel, bez Reacta: łatwo je sprawdzić testem.
import type { Data, Oferta, Task, Zlecenie } from '../app/ui.tsx';

const TZ = 'Europe/Warsaw';
export const dzien = (t: string | Date) => new Date(t).toLocaleDateString('sv-SE', { timeZone: TZ });
/** Dzień „dziś + n” w Polsce, jako RRRR-MM-DD. Liczony od południa, więc zmiana czasu go nie przesunie. */
export const dzienPlus = (n: number, teraz = new Date()) => { const d = new Date(dzien(teraz) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const godzina = (iso: string) => new Date(iso).toLocaleTimeString('pl-PL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
/** Ile dni kalendarzowych minęło: „dziś”, „wczoraj”, „4 dni temu”. */
export function dniTemu(iso: string, teraz = new Date()) {
  const n = Math.round((+new Date(dzien(teraz)) - +new Date(dzien(iso))) / 864e5);
  return n <= 0 ? 'dziś' : n === 1 ? 'wczoraj' : `${n} dni temu`;
}
export const kwota = (n: number | null | undefined) => n ? new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions).format(n) + ' zł' : '';
const spacje = (t: string) => t.replace(/(\d)[\s\u202f]+(?=\d|zł|dni|szt)/g, '$1\u00a0');

export type Rodzaj = 'wyslij' | 'dokoncz' | 'montaz-zalegly' | 'material' | 'odpowiedz' | 'po-pomiarze' | 'umow-pomiar' | 'umow-montaz' | 'rezygnacja';
export interface Krok { klucz: string; rodzaj: Rodzaj; kto: string; tekst: string; z: Zlecenie | null; o: Oferta | null; tel: string | null; zadanie?: string }

const KOLEJ: Rodzaj[] = ['montaz-zalegly', 'wyslij', 'dokoncz', 'material', 'odpowiedz', 'po-pomiarze', 'umow-pomiar', 'umow-montaz', 'rezygnacja'];
const zamkniete = (z: Zlecenie) => ['zamontowane', 'anulowane'].includes(z.stage);

/** Lista „Do zrobienia”. „klucz” to klucz zadania automatycznego o tej samej sprawie, żeby nie pokazać jej drugi raz w zadaniach. */
export function doZrobienia(d: Pick<Data, 'zlecenia' | 'oferty' | 'tasks' | 'user'>, teraz = new Date()): Krok[] {
  const dzis = dzien(teraz), out: (Krok & { od: number })[] = [];
  const dodaj = (rodzaj: Rodzaj, klucz: string, tekst: string, od: string, z: Zlecenie | null, o: Oferta | null = null, zadanie?: string) => out.push({
    rodzaj, klucz, tekst: spacje(tekst), od: +new Date(od), z, o, zadanie,
    kto: z?.client_name || o?.klient?.imie_nazwisko || (z ? `Zlecenie nr ${z.nr}` : 'Klient bez nazwiska'), tel: z?.client_phone || o?.klient?.telefon || null });
  const zlecenie = (id: string | null) => d.zlecenia.find(z => z.id === id) ?? null;

  for (const o of d.oferty) {
    const z = zlecenie(o.order_id), ile = kwota(o.wyliczenie?.brutto);
    if (o.status === 'szkic') {
      const policzona = !!o.pozycje.length && o.wyliczenie?.kompletna && !!ile;
      if (policzona) dodaj('wyslij', `szkic:${o.id}`, `Oferta jest policzona: ${ile}.`, o.updated_at, z, o);
      else dodaj('dokoncz', `szkic:${o.id}`, o.pytanie ? `Bot pyta: ${o.pytanie}` : o.pozycje.length ? 'Oferta jest zaczęta. Czegoś jeszcze brakuje.' : 'Oferta jest zaczęta, ale pusta.', o.updated_at, z, o);
    } else if (o.status === 'gotowa') dodaj('wyslij', `oferta-bez-odp:${o.id}`, `Oferta${ile ? ' ' + ile : ''} jest gotowa do wysłania.`, o.status_at, z, o);
    else if (o.status === 'wyslana') {
      // o ciszy przypomina reguła (po 3 dniach); „jeszcze myśli” odhacza jej zadanie i sprawa znika z listy
      const t = d.tasks.find(t => t.auto_key === `oferta-bez-odp:${o.id}` && !t.done_at);
      if (t) dodaj('odpowiedz', t.auto_key!, `Oferta${ile ? ' ' + ile : ''} wysłana ${dniTemu(o.status_at, teraz)}. Brak odpowiedzi.`, o.status_at, z, o, t.id);
    }
  }
  for (const z of d.zlecenia) {
    if (zamkniete(z)) continue;
    const mojPomiar = d.user.role !== 'wlasciciel' || !z.pomiar_user || z.pomiar_user === d.user.id;
    if (['zapytanie', 'pomiar'].includes(z.stage) && !z.pomiar_at && !z.oferty?.length) dodaj('umow-pomiar', `umow-pomiar:${z.id}`, `${z.title ? z.title + '. ' : ''}Nie ma terminu pomiaru.`, z.created_at, z);
    if (['zapytanie', 'pomiar'].includes(z.stage) && z.pomiar_at && +new Date(z.pomiar_at) < +teraz && !z.oferty?.length && mojPomiar)
      dodaj('po-pomiarze', `pomiar-bez-wyceny:${z.id}`, `Pomiar był ${dzien(z.pomiar_at) === dzis ? 'dziś o ' + godzina(z.pomiar_at) : dniTemu(z.pomiar_at, teraz)}. Trzeba zrobić ofertę.`, z.pomiar_at, z);
    // wycena bez żadnej ważnej oferty: klient odmówił albo ofertę usunięto; bez tego sprawa utknęłaby po cichu
    if (z.stage === 'wycena' && !z.oferty?.some(o => o.status !== 'odrzucona')) {
      const odm = z.historia_ofert?.find(o => o.status === 'odrzucona');
      if (odm) dodaj('rezygnacja', `rezygnacja:${z.id}`, `Klient nie wziął oferty (${dniTemu(odm.status_at, teraz)}). Zamknąć zlecenie czy zrobić nową ofertę?`, odm.status_at, z);
      else dodaj('po-pomiarze', `bez-oferty:${z.id}`, 'Nie ma jeszcze oferty.', z.stage_changed_at, z);
    }
    if (z.stage === 'zaakceptowana') {
      const od = d.oferty.find(o => o.order_id === z.id && o.status === 'przyjeta')?.status_at ?? z.stage_changed_at;
      dodaj('material', `zamow-material:${z.id}`, `Oferta przyjęta ${dniTemu(od, teraz)}. Trzeba zamówić materiał.`, od, z);
    }
    if (z.stage === 'gotowe_do_montazu' && !z.montaz_at) dodaj('umow-montaz', `umow-montaz:${z.id}`, 'Wszystko gotowe. Nie ma terminu montażu.', z.stage_changed_at, z);
    if (z.montaz_at && dzien(z.montaz_at) < dzis) dodaj('montaz-zalegly', `montaz-zalegly:${z.id}`, z.stage === 'gotowe_do_montazu' ? `Montaż był umówiony ${dniTemu(z.montaz_at, teraz)}. Czy wszystko zamontowane?` : `Termin montażu minął ${dniTemu(z.montaz_at, teraz)}, a zlecenie nie jest gotowe.`, z.montaz_at, z);
  }
  return out.sort((a, b) => KOLEJ.indexOf(a.rodzaj) - KOLEJ.indexOf(b.rodzaj) || a.od - b.od).map(({ od: _, ...k }) => k);
}

export interface Wyjazd { z: Zlecenie; co: 'pomiar' | 'montaz'; at: string; user: string | null; stan: 'przed' | 'zrobione' | 'niegotowe' }
const PRZED_MONTAZEM = ['zapytanie', 'pomiar', 'wycena', 'zaakceptowana', 'material_zamowiony', 'produkcja'];
/** Pomiary i montaże w podanych dniach. Pomiar jest na liście także wtedy, gdy zlecenie ma już ofertę (np. szkic z zapytania). */
export function wyjazdy(zlecenia: Zlecenie[], od: string, do_: string, teraz = new Date()): Wyjazd[] {
  const w: Wyjazd[] = [], pasuje = (at: string | null): at is string => !!at && dzien(at) >= od && dzien(at) <= do_;
  for (const z of zlecenia) {
    if (z.stage === 'anulowane') continue;
    if (pasuje(z.pomiar_at)) w.push({ z, co: 'pomiar', at: z.pomiar_at, user: z.pomiar_user,
      stan: +new Date(z.pomiar_at) < +teraz && (!!z.oferty?.length || !['zapytanie', 'pomiar'].includes(z.stage)) ? 'zrobione' : 'przed' });
    if (pasuje(z.montaz_at)) w.push({ z, co: 'montaz', at: z.montaz_at, user: z.montaz_user, stan: z.stage === 'zamontowane' ? 'zrobione' : PRZED_MONTAZEM.includes(z.stage) ? 'niegotowe' : 'przed' });
  }
  return w.sort((a, b) => +new Date(a.at) - +new Date(b.at));
}

/** Zadania wpisane przez ludzi plus te automatyczne, których nie ma już w „Do zrobienia”. */
export const zadaniaBezPowtorek = (tasks: Task[], kroki: Krok[]) => { const sa = new Set(kroki.map(k => k.klucz)); return tasks.filter(t => !t.auto_key || (!t.done_at && !sa.has(t.auto_key))); };

/** „Marek (zakład)” → „Marek”. */
export const imie = (n: string | null | undefined) => (n ?? '').replace(/\s*\(.*\)\s*$/, '').trim().split(/\s+/)[0] ?? '';
