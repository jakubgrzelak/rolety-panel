// Lista i karta zlecenia: na którym z 7 kroków jest sprawa, co się z nią dzieje i czy na kogoś czeka.
// Czyste funkcje, jak w dzis.ts; „Czeka na Ciebie” u szefa i biura to dokładnie te same sprawy co „Do zrobienia” w „Dziś”.
import type { Data, Zlecenie } from '../app/ui.tsx';
import { dniTemu, dzien, dzienPlus, godzina, type Krok } from './dzis.ts';

export const KROKI = ['Zapytanie', 'Pomiar', 'Oferta', 'Zgoda klienta', 'Materiał', 'Produkcja', 'Montaż'];
export const zakonczone = (z: Pick<Zlecenie, 'stage'>) => ['zamontowane', 'anulowane'].includes(z.stage);

/** Numer bieżącego kroku od 0; tyle samo kroków jest już za nami. 7 = wszystko zrobione. */
export function krokZlecenia(z: Zlecenie, teraz = new Date()): number {
  switch (z.stage) {
    case 'zapytanie': case 'pomiar': return z.pomiar_at && +new Date(z.pomiar_at) > +teraz ? 1 : z.pomiar_at || z.oferty?.length ? 2 : 1;
    case 'wycena': return z.oferty?.some(o => o.status === 'wyslana') ? 3 : 2;
    case 'zaakceptowana': return 4;
    case 'material_zamowiony': case 'produkcja': return 5;
    case 'gotowe_do_montazu': return 6;
    default: return 7;
  }
}

export type Filtr = 'wszystkie' | 'oferty' | 'produkcja' | 'montaz';
export const FILTRY: [Filtr, string][] = [['wszystkie', 'Wszystkie'], ['oferty', 'Oferty'], ['produkcja', 'Produkcja'], ['montaz', 'Montaż']];
export const wFiltrze = (z: Zlecenie, f: Filtr) => !zakonczone(z) && (f === 'wszystkie' || f === (
  ['zapytanie', 'pomiar', 'wycena'].includes(z.stage) ? 'oferty' : z.stage === 'gotowe_do_montazu' ? 'montaz' : 'produkcja'));

/** „dziś 13:00”, „jutro 10:00”, „pt. 2.01 10:00” */
export function termin(iso: string, teraz = new Date()) {
  const d = dzien(iso);
  return `${d === dzienPlus(0, teraz) ? 'dziś' : d === dzienPlus(1, teraz) ? 'jutro' : d === dzienPlus(-1, teraz) ? 'wczoraj' : new Date(iso).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', weekday: 'short', day: 'numeric', month: '2-digit' })} ${godzina(iso)}`;
}

export interface Stan { z: Zlecenie; tekst: string; czeka: boolean; kroki: Krok[] }
const KROTKO: Record<Krok['rodzaj'], (k: Krok, teraz: Date) => string> = {
  wyslij: k => k.o?.status === 'szkic' ? 'Oferta do sprawdzenia' : 'Oferta do wysłania', dokoncz: k => k.o?.pytanie ? 'Bot czeka na odpowiedź' : 'Oferta do dokończenia',
  material: () => 'Zamów materiał', odpowiedz: (k, t) => `Zadzwoń, oferta wysłana ${dniTemu(k.o!.status_at, t)}`, 'po-pomiarze': () => 'Zrób ofertę',
  'umow-pomiar': () => 'Umów pomiar', 'umow-montaz': () => 'Umów montaż', 'montaz-zalegly': () => 'Minął termin montażu', rezygnacja: () => 'Klient zrezygnował',
};

/** Jedno krótkie zdanie o zleceniu. kroki = doZrobienia(d): tylko dla szefa i biura, zakład i monter mają swoje. */
export function stanZlecenia(z: Zlecenie, d: Pick<Data, 'oferty' | 'user'>, kroki: Krok[], teraz = new Date()): Stan {
  const stan = (tekst: string, czeka = false, k: Krok[] = []): Stan => ({ z, tekst, czeka, kroki: k });
  const rola = d.user.role, od = dniTemu(z.stage_changed_at, teraz);
  const produkcja = ['dziś', 'wczoraj'].includes(od) ? `W produkcji od ${od}` : `W produkcji, zaczęte ${od}`;
  if (z.stage === 'anulowane') return stan(`Anulowane ${od}`);
  if (z.stage === 'zamontowane') return stan(`Zamontowane ${od}`);
  if (rola === 'zaklad' && ['material_zamowiony', 'produkcja'].includes(z.stage)) return stan(z.stage === 'produkcja' ? produkcja : 'Można zaczynać produkcję', true);
  if (rola === 'monter' && z.stage === 'gotowe_do_montazu' && (!z.montaz_user || z.montaz_user === d.user.id)) {
    if (!z.montaz_at) return stan('Umów montaż', true);
    if (dzien(z.montaz_at) < dzien(teraz)) return stan('Minął termin montażu', true);
    if (dzien(z.montaz_at) === dzien(teraz)) return stan(`Montaż ${termin(z.montaz_at, teraz)}`, true);
  }
  const moje = ['zaklad', 'monter'].includes(rola) ? [] : kroki.filter(k => k.z?.id === z.id);
  if (moje.length) return stan(KROTKO[moje[0].rodzaj](moje[0], teraz), true, moje);
  const montaz = z.montaz_at ? `montaż ${termin(z.montaz_at, teraz)}` : '';
  switch (z.stage) {
    case 'zapytanie': case 'pomiar': return stan(!z.pomiar_at ? 'Bez terminu pomiaru' : +new Date(z.pomiar_at) > +teraz ? `Pomiar ${termin(z.pomiar_at, teraz)}` : 'Po pomiarze, przed ofertą');
    case 'wycena': { const o = d.oferty.find(o => o.order_id === z.id && o.status === 'wyslana'); return stan(o ? `Oferta wysłana ${dniTemu(o.status_at, teraz)}` : ['zaklad', 'monter'].includes(rola) ? 'Jeszcze bez zgody klienta' : 'Oferta w przygotowaniu'); }
    case 'zaakceptowana': return stan('Czeka na materiał');
    case 'material_zamowiony': return stan(['Materiał zamówiony ' + od, montaz].filter(Boolean).join(', '));
    case 'produkcja': return stan([produkcja, montaz].filter(Boolean).join(', '));
    default: return stan(montaz ? 'M' + montaz.slice(1) : 'Gotowe do montażu');
  }
}

const bezPl = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
/** Wszystkie słowa z „q” są w tekście (bez polskich znaków też działa) albo „q” to kawałek numeru telefonu. */
export function tekstPasuje(q: string, telefon: string | null, tekst: string) {
  const cyfry = q.replace(/\D/g, '');
  return (cyfry.length >= 3 && !/[a-ząćęłńóśźż]/i.test(q) && (telefon ?? '').replace(/\D/g, '').includes(cyfry))
    || bezPl(q).split(/\s+/).filter(Boolean).every(w => bezPl(tekst).includes(w));
}
/** Szukanie zlecenia po nazwisku, opisie, adresie, numerze zlecenia albo kawałku telefonu. */
export const pasuje = (z: Zlecenie, q: string) => tekstPasuje(q, z.client_phone, `${z.client_name ?? ''} ${z.title} ${z.address} ${z.nr}`);
