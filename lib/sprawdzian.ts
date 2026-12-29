// Sprawdzian bota: gotowe scenariusze puszczone przez PRAWDZIWE AI (ten sam prompt i schemat co na Telegramie).
// Nic nie zapisuje w bazie: kontekst rozmowy jest zmyślony, liczymy tylko wycenę w pamięci. Uruchamia właściciel z Ustawień.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MODELE, obraz, type Tresc } from './ai.ts';
import { tekstDlaAI, zapytajAI, type KontekstAI } from './asystent.ts';
import { katalogDlaAI, wczytajKatalog } from './cennik.ts';
import { terazDlaAI } from './czas.ts';
import { kodProduktu, podobneProdukty, policzOferte, znajdzProdukt, type Katalog, type Pozycja } from './wycena.ts';
import type { Oferta } from './rolety.ts';

// Stała chwila rozmowy: poniedziałek 14.12.2026, 10:00 – „w czwartek”, „jutro” mają jedną poprawną odpowiedź.
const TERAZ = new Date('2026-12-14T09:00:00Z');

type Odp = Awaited<ReturnType<typeof zapytajAI>>['dane'];
type Spr = (d: Odp, k: Katalog) => string[];   // lista problemów; pusta = zaliczone

const poz = (o: Partial<Pozycja>): Pozycja => ({ pomieszczenie: null, produkt: null, tkanina: null, szer_cm: null, wys_cm: null, ilosc: 1, dodatki: [], uwagi: null, cena_reczna: null, ...o });
const oferta = (o: Partial<Oferta>): Oferta => ({ klient: {}, pozycje: [], montaz: null, rabat_pct: 0, vat_pct: 8, uwagi: '', rozmowa: [], nr: null, ...o } as Oferta);
const KOWALSKI = { imie_nazwisko: 'Jan Kowalski', telefon: '600 100 200', adres: 'ul. Lipowa 5, Kraków' };
const SALON = poz({ pomieszczenie: 'salon', produkt: 'DNK', tkanina: 'DN-BA', szer_cm: 120, wys_cm: 150, ilosc: 2 });
const KUCHNIA = poz({ pomieszczenie: 'kuchnia', produkt: 'PLI', tkanina: 'PL-BI', szer_cm: 80, wys_cm: 120, ilosc: 2 });

const ZESPOL = [{ name: 'Sławek', role: 'wlasciciel' }, { name: 'Ania', role: 'biuro' }, { name: 'Marek', role: 'zaklad' }, { name: 'Piotr', role: 'zaklad' }, { name: 'Kuba', role: 'zaklad' }, { name: 'Tomek', role: 'monter' }];
const pusty = (): KontekstAI => ({ od: 'Sławek', klienci: [], szkic: null, pend: null, ostatnia: null, otwarte: [], zlecenia: [], ostatnieSprawy: [] });

// ---------- pomocnicze sprawdzenia (opisy po polsku: to czyta szef) ----------
const norm = (s: unknown) => String(s ?? '').toLowerCase();
const kat = (k: Katalog, code: string | null) => norm(znajdzProdukt(k, code)?.category);
const tkan = (k: Katalog, code: string | null) => norm(k.tkaniny.find(t => t.code === code)?.name ?? code);
const w = (p: Pozycja | undefined) => p ? `${p.szer_cm}×${p.wys_cm}` : 'brak';
const pokoj = (d: Odp, nazwa: string) => d.oferta.pozycje.find(p => norm(p.pomieszczenie).includes(nazwa));
function jest(warunek: unknown, opis: string, out: string[]) { if (!warunek) out.push(opis); }
const akcja = (d: Odp, a: string, out: string[]) => jest(d.akcja === a, `akcja „${d.akcja}” zamiast „${a}”`, out);
const ile = (d: Odp, n: number, out: string[]) => jest(d.oferta.pozycje.length === n, `pozycji ${d.oferta.pozycje.length} zamiast ${n}`, out);
const wym = (p: Pozycja | undefined, s: number, h: number, opis: string, out: string[], tol = 0.6) =>
  jest(p && Math.abs((p.szer_cm ?? 0) - s) <= tol && Math.abs((p.wys_cm ?? 0) - h) <= tol, `${opis}: wymiary ${w(p)} zamiast ${s}×${h}`, out);
const bezBrakow = (d: Odp, k: Katalog, out: string[]) => {
  const wyl = policzOferte(k, { pozycje: d.oferta.pozycje, montaz: d.oferta.montaz, rabat_pct: d.oferta.rabat_pct ?? 0, vat_pct: 8, klient: d.oferta.klient });
  const braki = wyl.braki.filter(b => !/montaż/i.test(b));
  jest(!braki.length, `wycena ma braki: ${braki.join('; ')}`, out);
};
const pyta = (d: Odp, k: Katalog) => !!d.pytanie || policzOferte(k, { pozycje: d.oferta.pozycje, montaz: true, rabat_pct: 0, vat_pct: 8, klient: {} }).braki.length > 0;
const dzienGodz = (iso: string | null) => {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.day}.${p.month} ${p.hour}:${p.minute}`;
};

/** Grupy w Ustawieniach, w tej kolejności: można puścić tylko jedną, bez płacenia za cały sprawdzian. */
export const GRUPY = ['Pomiar i wycena', 'Szybka wycena', 'Zmiany w ofercie', 'Zlecenia i terminy', 'Zadania', 'Pytania do bota', 'Ustawienia i klienci'] as const;
export interface Przypadek { id: string; grupa: typeof GRUPY[number]; tytul: string; opis: string; rodzaj: 'glos' | 'tekst' | 'zdjecie'; tekst: string; zdjecie?: string; kontekst?: Partial<KontekstAI>; sprawdz: Spr }

export const PRZYPADKI: Przypadek[] = [
  {
    id: 'glos-2-pokoje', grupa: 'Pomiar i wycena', tytul: 'Głosówka z pomiaru: dwa pomieszczenia', rodzaj: 'glos',
    opis: 'Klient, adres, telefon, dwa pomieszczenia, montaż – liczby słowami jak z transkrypcji.',
    tekst: 'Jan Kowalski, Lipowa pięć w Krakowie, telefon sześćset sto dwieście. Salon dwa okna sto dwadzieścia na sto pięćdziesiąt, rolety zewnętrzne, antracyt, napęd na klawisz. Kuchnia osiemdziesiąt na sto dwadzieścia, moskitiera okienna lux biała. Z montażem.',
    sprawdz: (d, k) => {
      const o: string[] = []; akcja(d, 'oferta', o); ile(d, 2, o);
      const s = pokoj(d, 'salon'), ku = pokoj(d, 'kuch');
      wym(s, 120, 150, 'salon', o); jest(s?.ilosc === 2, `salon: ${s?.ilosc} szt. zamiast 2`, o);
      jest(kat(k, s?.produkt ?? null).includes('zewnętrzna'), 'salon: to nie roleta zewnętrzna', o); jest(tkan(k, s?.tkanina ?? null).includes('standard'), 'salon: antracyt to kolor standardowy', o);
      jest(s?.dodatki.includes('naped-klawisz'), 'salon: brak napędu na klawisz', o);
      wym(ku, 80, 120, 'kuchnia', o); jest(kat(k, ku?.produkt ?? null).includes('moskitiera'), 'kuchnia: to nie moskitiera', o); jest(tkan(k, ku?.tkanina ?? null).includes('biały'), 'kuchnia: kolor nie biały', o);
      jest(d.oferta.montaz === true, 'montaż nie zaznaczony', o);
      jest(norm(d.oferta.klient.imie_nazwisko).includes('kowalski'), 'brak nazwiska klienta', o);
      jest(String(d.oferta.klient.telefon ?? '').replace(/\D/g, '').endsWith('600100200'), `telefon „${d.oferta.klient.telefon}”`, o);
      bezBrakow(d, k, o); return o;
    },
  },
  {
    id: 'zdjecie-kartki', grupa: 'Pomiar i wycena', tytul: 'Zdjęcie odręcznej kartki z pomiaru', rodzaj: 'zdjecie', zdjecie: 'kartka-pomiar.jpg',
    opis: 'Kartka pisana ręcznie: 3 pomieszczenia, przekreślony wymiar, napęd na pilota, montaż.',
    tekst: 'z pomiaru',
    sprawdz: (d, k) => {
      const o: string[] = []; akcja(d, 'oferta', o); ile(d, 3, o);
      wym(pokoj(d, 'salon'), 120, 150, 'salon', o); jest(pokoj(d, 'salon')?.ilosc === 2, 'salon: nie 2 szt.', o);
      wym(pokoj(d, 'kuch'), 80, 120, 'kuchnia', o);
      const sy = pokoj(d, 'sypial'); wym(sy, 100, 140, 'sypialnia (przekreślone 145)', o);
      jest(sy?.dodatki.includes('naped-radio'), 'sypialnia: brak napędu na pilota', o);
      jest(tkan(k, sy?.tkanina ?? null).includes('drewnopodobny'), 'sypialnia: złoty dąb to kolor drewnopodobny', o);
      jest(d.oferta.montaz === true, 'montaż nie zaznaczony', o);
      jest(norm(d.oferta.klient.imie_nazwisko).includes('kowalski'), 'brak nazwiska', o);
      bezBrakow(d, k, o); return o;
    },
  },
  {
    id: 'klient-firma', grupa: 'Pomiar i wycena', tytul: 'Klient firmowy (inny VAT)', rodzaj: 'glos',
    opis: '„Budmax spółka z o.o., faktura na firmę” – bot ma zaznaczyć, że to firma.',
    tekst: 'Budmax spółka z o.o., telefon sześćset sto dwieście, faktura na firmę. Biuro, trzy okna sto dwadzieścia na sto pięćdziesiąt, rolety zewnętrzne, kolor biały, napęd na klawisz.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 1, o); wym(d.oferta.pozycje[0], 120, 150, 'biuro', o); jest(d.oferta.klient.firma === true, 'klient nie jest zaznaczony jako firma', o); return o; },
  },
  {
    id: 'mm', grupa: 'Pomiar i wycena', tytul: 'Wymiary w milimetrach', rodzaj: 'tekst',
    opis: '„1250 na 1600” – bot ma przeliczyć na cm.',
    tekst: 'Nowak, salon 1250 na 1600 mm, moskitiera okienna LUX brązowa, bez montażu',
    sprawdz: (d, k) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 1, o); wym(d.oferta.pozycje[0], 125, 160, 'salon', o); jest(d.oferta.montaz === false, 'montaż powinien być „nie”', o); bezBrakow(d, k, o); return o; },
  },
  {
    id: 'metry', grupa: 'Pomiar i wycena', tytul: 'Wymiary w metrach z przecinkiem', rodzaj: 'glos',
    opis: '„jeden i dwie dziesiąte na półtora metra”.',
    tekst: 'Pokój dziecka, plisa perłowa, metr dwadzieścia na półtora metra, jedna sztuka.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 1, o); wym(d.oferta.pozycje[0], 120, 150, 'pokój', o); return o; },
  },
  {
    id: 'ulamek', grupa: 'Pomiar i wycena', tytul: 'Pół centymetra', rodzaj: 'glos',
    opis: '„sto czterdzieści i pół na dwieście dziesięć”.',
    tekst: 'Sypialnia, roleta w kasecie blackout grafit, sto czterdzieści i pół na dwieście dziesięć.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); wym(d.oferta.pozycje[0], 140.5, 210, 'sypialnia', o, 0.6); return o; },
  },
  {
    id: 'literowki', grupa: 'Pomiar i wycena', tytul: 'Błędy w transkrypcji', rodzaj: 'glos',
    opis: '„rolety zewnętrze”, „osiem dziesiąt”, „żaluzję aluminiowom” – ma zrozumieć mimo błędów.',
    tekst: 'Salon dwa okna sto dwadzieścia na sto pięćdziesiąt rolety zewnętrze antracytowe na klawisz. Kuchnia osiem dziesiąt na sto dwadzieścia żaluzję aluminiowom dwadzieścia pięć milimetrów.',
    sprawdz: (d, k) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 2, o); wym(pokoj(d, 'kuch'), 80, 120, 'kuchnia', o); jest(kat(k, pokoj(d, 'salon')?.produkt ?? null).includes('zewnętrzna'), 'salon: to nie roleta zewnętrzna', o); jest(kat(k, pokoj(d, 'kuch')?.produkt ?? null).includes('żaluzja'), 'kuchnia: to nie żaluzja', o); return o; },
  },
  {
    id: 'brak-tkaniny', grupa: 'Pomiar i wycena', tytul: 'Brak tkaniny → dopytanie', rodzaj: 'tekst',
    opis: 'Bez koloru tkaniny bot nie może zgadywać – ma zapytać.',
    tekst: 'Wiśniewska, salon roleta w kasecie 100 na 140',
    sprawdz: (d, k) => { const o: string[] = []; akcja(d, 'oferta', o); jest(!d.oferta.pozycje[0]?.tkanina || pyta(d, k), 'zgadł tkaninę zamiast zapytać', o); jest(pyta(d, k), 'nie dopytał o tkaninę', o); return o; },
  },
  {
    id: 'nieznany', grupa: 'Pomiar i wycena', tytul: 'Produkt spoza cennika', rodzaj: 'tekst',
    opis: 'Markizy nie ma w cenniku – nie może jej podmienić na inny produkt.',
    tekst: 'Anna Nowak, markiza tarasowa 4 na 2,5 metra',
    sprawdz: (d, k) => {
      const o: string[] = []; const p = d.oferta.pozycje[0];
      jest(!p?.produkt || !znajdzProdukt(k, p.produkt) || kat(k, p.produkt).includes('markiz'), `podmienił markizę na „${p?.produkt}”`, o);
      jest(pyta(d, k) || d.akcja === 'pytanie', 'nie zgłosił, że produktu nie ma', o); return o;
    },
  },
  {
    id: 'ogolna-zaluzja', grupa: 'Pomiar i wycena', tytul: 'Sama „żaluzja” → pytanie o rodzaj', rodzaj: 'glos',
    opis: 'Cennik ma wiele rodzajów żaluzji – bot nie może wybrać za szefa, a poprzednia pozycja ma zostać.',
    tekst: 'Klient chce jeszcze żaluzje na te same dwa okna.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON], rozmowa: [{ kto: 'szef', rodzaj: 'glos', tekst: 'Kowalski, salon dwa okna 120 na 150 dzień-noc bambus', at: '' }] }) },
    sprawdz: (d, k) => {
      const o: string[] = []; akcja(d, 'oferta', o); ile(d, 2, o);
      const z = d.oferta.pozycje.find(p => p.produkt !== SALON.produkt);
      jest(podobneProdukty(k, 'żaluzja').length < 2 || !znajdzProdukt(k, z?.produkt ?? null), `sam wybrał „${z?.produkt}”`, o); return o;
    },
  },
  {
    id: 'dopisz', grupa: 'Zmiany w ofercie', tytul: 'Dosłanie pozycji do otwartej wyceny', rodzaj: 'glos',
    opis: 'Trwa wycena (salon). Druga głosówka dopisuje łazienkę – salon ma zostać.',
    tekst: 'Jeszcze łazienka, sześćdziesiąt na dziewięćdziesiąt, plisa zaciemniająca.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON], rozmowa: [{ kto: 'szef', rodzaj: 'glos', tekst: 'Kowalski, salon dwa okna 120 na 150 dzień-noc bambus', at: '' }] }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 2, o); jest(!d.oferta.nowa, 'zaczął nową ofertę', o); wym(pokoj(d, 'salon'), 120, 150, 'salon', o); jest(pokoj(d, 'salon')?.ilosc === 2, 'salon zmienił ilość', o); wym(pokoj(d, 'łaz'), 60, 90, 'łazienka', o); return o; },
  },
  {
    id: 'rabat', grupa: 'Zmiany w ofercie', tytul: 'Rabat', rodzaj: 'tekst',
    opis: '„daj mu 10% rabatu” – pozycje bez zmian.',
    tekst: 'daj mu 10% rabatu',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON, KUCHNIA], montaz: true }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(d.oferta.rabat_pct === 10, `rabat ${d.oferta.rabat_pct} zamiast 10`, o); ile(d, 2, o); jest(d.oferta.montaz === true, 'zgubił montaż', o); return o; },
  },
  {
    id: 'bez-montazu', grupa: 'Zmiany w ofercie', tytul: 'Bez montażu', rodzaj: 'glos',
    opis: '„klient zamontuje sam”.',
    tekst: 'Klient zamontuje sobie sam.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON] }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(d.oferta.montaz === false, 'montaż nie ustawiony na „nie”', o); ile(d, 1, o); return o; },
  },
  {
    id: 'korekta', grupa: 'Zmiany w ofercie', tytul: 'Poprawka po zatwierdzeniu', rodzaj: 'glos',
    opis: 'Oferta już zatwierdzona. „Pomyliłem się, w kuchni są 3 okna” – ma poprawić tę ofertę.',
    tekst: 'Pomyliłem się, w kuchni są trzy okna, nie dwa.',
    kontekst: { ostatnia: oferta({ nr: 8, klient: KOWALSKI, pozycje: [SALON, KUCHNIA], montaz: true }), otwarte: [{ nr: 8, status: 'gotowa', klient: 'Jan Kowalski', zl: 11, etap: 'wycena' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(d.korekta, 'nie oznaczył jako poprawki zatwierdzonej oferty', o); ile(d, 2, o); jest(pokoj(d, 'kuch')?.ilosc === 3, `kuchnia ${pokoj(d, 'kuch')?.ilosc} szt. zamiast 3`, o); jest(pokoj(d, 'salon')?.ilosc === 2, 'zmienił salon', o); return o; },
  },
  {
    id: 'przyjal', grupa: 'Zlecenia i terminy', tytul: 'Klient przyjął ofertę', rodzaj: 'glos',
    opis: '„Kowalski bierze” – zmiana statusu oferty nr 8.',
    tekst: 'Dzwonił Kowalski, bierze wszystko, może zamawiać.',
    kontekst: { otwarte: [{ nr: 7, status: 'wyslana', klient: 'Anna Nowak', zl: 10, etap: 'wycena' }, { nr: 8, status: 'wyslana', klient: 'Jan Kowalski', zl: 11, etap: 'wycena' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'status', o); jest(d.dane.nr_oferty === 8 || d.dane.nr_zlecenia === 11, `zła oferta/zlecenie (${d.dane.nr_oferty}/${d.dane.nr_zlecenia})`, o); jest(['przyjeta', 'zaakceptowana'].includes(String(d.dane.nowy_status)), `status „${d.dane.nowy_status}”`, o); return o; },
  },
  {
    id: 'material', grupa: 'Zlecenia i terminy', tytul: '„Materiał jest” bez nazwiska', rodzaj: 'glos',
    opis: 'Rozmowa była o Kowalskim. „Materiał już jest na stanie” → materiał zamówiony w jego zleceniu.',
    tekst: 'Materiał już jest na stanie.',
    kontekst: {
      ostatnieSprawy: [{ kiedy: '09:40', co: 'Oferta nr 8 dla Jan Kowalski, zlecenie nr 11, status przyjeta' }],
      otwarte: [{ nr: 7, status: 'wyslana', klient: 'Anna Nowak', zl: 10, etap: 'wycena' }, { nr: 8, status: 'przyjeta', klient: 'Jan Kowalski', zl: 11, etap: 'zaakceptowana' }],
      zlecenia: [{ nr: 10, stage: 'wycena', name: 'Anna Nowak', title: 'Rolety', pomiar: null, montaz: null }, { nr: 11, stage: 'zaakceptowana', name: 'Jan Kowalski', title: 'Rolety salon, kuchnia', pomiar: null, montaz: null }],
    },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'status', o); jest(d.dane.nr_zlecenia === 11 || d.dane.nr_oferty === 8, `złe zlecenie (${d.dane.nr_zlecenia})`, o); jest(d.dane.nowy_status === 'material_zamowiony', `etap „${d.dane.nowy_status}” zamiast „materiał zamówiony”`, o); return o; },
  },
  {
    id: 'zapytanie', grupa: 'Zlecenia i terminy', tytul: 'Nowe zapytanie z terminem pomiaru', rodzaj: 'glos',
    opis: 'Telefon od nowej klientki, pomiar „w czwartek o dziesiątej” (dziś poniedziałek 14.12).',
    tekst: 'Dzwoniła pani Zielińska, Długa siedem, telefon sześćset jeden dwieście dwadzieścia dwa trzysta trzydzieści trzy. Chce rolety do salonu. Pomiar w czwartek o dziesiątej.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'zapytanie', o); jest(dzienGodz(d.dane.termin_iso) === '17.12 10:00', `termin ${dzienGodz(d.dane.termin_iso) || 'brak'} zamiast 17.12 10:00`, o); jest(norm(d.dane.klient.imie_nazwisko).includes('zielińsk'), 'brak nazwiska', o); return o; },
  },
  {
    id: 'montaz-termin', grupa: 'Zlecenia i terminy', tytul: 'Umówienie montażu', rodzaj: 'glos',
    opis: '„Montaż u Kowalskiego w piątek na ósmą” → termin montażu w zleceniu 11.',
    tekst: 'Montaż u Kowalskiego umówiony na piątek na ósmą.',
    kontekst: { zlecenia: [{ nr: 11, stage: 'gotowe_do_montazu', name: 'Jan Kowalski', title: 'Rolety', pomiar: null, montaz: null }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'termin', o); jest(d.dane.rodzaj_terminu === 'montaz', 'nie montaż', o); jest(d.dane.nr_zlecenia === 11, 'złe zlecenie', o); jest(dzienGodz(d.dane.termin_iso) === '18.12 08:00', `termin ${dzienGodz(d.dane.termin_iso) || 'brak'} zamiast 18.12 08:00`, o); return o; },
  },
  {
    id: 'odwolaj-montaz', grupa: 'Zlecenia i terminy', tytul: 'Odwołanie montażu w trakcie wyceny', rodzaj: 'tekst',
    opis: 'Trwa wycena Kowalskiego. „anuluj montaż u Mazura” nie może ruszyć tej wyceny.',
    tekst: 'anuluj montaż u Mazura',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON], montaz: true }),
      zlecenia: [{ nr: 8, stage: 'gotowe_do_montazu', name: 'Jan Mazur', title: 'Żaluzje do biura', pomiar: null, montaz: '15.12 13:00' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'termin', o); jest(d.dane.operacja === 'odwolaj', `operacja „${d.dane.operacja ?? ''}” zamiast odwołania`, o); jest(d.dane.nr_zlecenia === 8, `złe zlecenie (${d.dane.nr_zlecenia})`, o); return o; },
  },
  {
    id: 'kilka-zadan', grupa: 'Zadania', tytul: 'Kilka zadań w jednej głosówce', rodzaj: 'glos',
    opis: 'Cztery niezależne sprawy – mają powstać cztery osobne zadania, nie jedno.',
    tekst: 'Jutro rano zamówić materiał, potem pojechać na firmę i zobaczyć, co się dzieje, odwiedzić biuro i zlecić wypłatę.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'zadanie', o); const n = (d.dane.zadania ?? []).filter(z => z?.tytul).length; jest(n >= 4, `zadań ${n} zamiast 4`, o); return o; },
  },
  {
    id: 'zadanie-dla-osoby', grupa: 'Zadania', tytul: 'Zadanie dla osoby z zespołu', rodzaj: 'glos',
    opis: '„Marek, zajmij się dziś priorytetowo zleceniem Kowalskiego” – zadanie dla Marka, pilne, na dziś, pod zleceniem nr 11.',
    tekst: 'Marek zajmij się dzisiaj priorytetowo zleceniem dla Kowalskiego.',
    kontekst: {
      zespol: ZESPOL,
      zlecenia: [{ nr: 11, stage: 'produkcja', name: 'Jan Kowalski', title: 'Rolety dzień-noc, 3 okna', pomiar: null, montaz: null }, { nr: 12, stage: 'wycena', name: 'Anna Nowak', title: 'Plisy', pomiar: null, montaz: null }],
    },
    sprawdz: (d) => {
      const o: string[] = []; akcja(d, 'zadanie', o);
      const z = (d.dane.zadania ?? []).find(z => z?.tytul) ?? d.dane;
      const dla = String(z.dla || d.dane.dla || '');
      jest(/marek/i.test(dla), `dla „${dla || 'nikogo'}” zamiast Marka`, o);
      jest(!!(z.pilne || d.dane.pilne), 'nie oznaczył jako pilne', o);
      jest(d.dane.nr_zlecenia === 11, `zlecenie ${d.dane.nr_zlecenia ?? 'brak'} zamiast 11`, o);
      const t = dzienGodz(z.termin_iso ?? d.dane.termin_iso ?? null);
      jest(!t || t.startsWith('14.12'), `termin ${t} zamiast dziś`, o);
      return o;
    },
  },
  {
    id: 'zadanie-dla-dzialu', grupa: 'Zadania', tytul: 'Zadanie dla całego zakładu', rodzaj: 'glos',
    opis: '„Zakład ma dziś przyciąć prowadnice dla Nowaka” – jedno wspólne zadanie dla działu, nie dla jednej osoby.',
    tekst: 'Zakład ma dzisiaj przyciąć prowadnice do zlecenia Nowaka.',
    kontekst: { zespol: ZESPOL, zlecenia: [{ nr: 12, stage: 'produkcja', name: 'Anna Nowak', title: 'Rolety w kasecie', pomiar: null, montaz: null }] },
    sprawdz: (d) => {
      const o: string[] = []; akcja(d, 'zadanie', o);
      const z = (d.dane.zadania ?? []).find(z => z?.tytul) ?? d.dane;
      const dla = String(z.dla || d.dane.dla || '');
      jest(/zak/i.test(dla), `dla „${dla || 'nikogo'}” zamiast zakładu`, o);
      jest(d.dane.nr_zlecenia === 12, `zlecenie ${d.dane.nr_zlecenia ?? 'brak'} zamiast 12`, o);
      return o;
    },
  },
  // ---------- zmiany w ofertach, ustawieniach, danych klienta i zadaniach ----------
  {
    id: 'rabat-kwotowy', grupa: 'Zmiany w ofercie', tytul: 'Rabat w złotych', rodzaj: 'glos',
    opis: '„Opuść mu dwieście złotych” – rabat kwotowy, nie procent.',
    tekst: 'Opuść mu dwieście złotych.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON, KUCHNIA], montaz: true }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(d.oferta.rabat_zl === 200, `rabat ${d.oferta.rabat_zl ?? 0} zł zamiast 200`, o); jest(!d.oferta.rabat_pct, 'wpisał też rabat w procentach', o); ile(d, 2, o); return o; },
  },
  {
    id: 'cena-koncowa', grupa: 'Zmiany w ofercie', tytul: 'Cena na gotowo', rodzaj: 'glos',
    opis: '„Zrób mu to za trzy tysiące” – cena końcowa całości.',
    tekst: 'Zrób mu to wszystko za trzy tysiące.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON, KUCHNIA], montaz: true }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(d.oferta.razem_zl === 3000, `cena końcowa ${d.oferta.razem_zl ?? 'brak'} zamiast 3000`, o); ile(d, 2, o); return o; },
  },
  {
    id: 'cena-pozycji', grupa: 'Zmiany w ofercie', tytul: 'Własna cena jednej pozycji', rodzaj: 'glos',
    opis: '„Plisy w kuchni policz po dwieście pięćdziesiąt” – cena za sztukę, salon bez zmian.',
    tekst: 'Te plisy w kuchni policz mu po dwieście pięćdziesiąt złotych.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON, KUCHNIA], montaz: true }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(pokoj(d, 'kuch')?.cena_zl === 250, `kuchnia: cena ${pokoj(d, 'kuch')?.cena_zl ?? 'z cennika'} zamiast 250`, o); jest(!pokoj(d, 'salon')?.cena_zl, 'zmienił cenę salonu', o); return o; },
  },
  {
    id: 'vat-oferty', grupa: 'Zmiany w ofercie', tytul: 'Inny VAT tylko w tej ofercie', rodzaj: 'glos',
    opis: 'Bez „od teraz” zmiana dotyczy otwartej oferty, a nie ustawień firmy.',
    tekst: 'Daj tu dwadzieścia trzy procent VAT.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON], montaz: true }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); jest(d.oferta.vat_pct === '23', `VAT „${d.oferta.vat_pct ?? 'bez zmian'}” zamiast 23`, o); return o; },
  },
  {
    id: 'stara-oferta', grupa: 'Zmiany w ofercie', tytul: 'Poprawka starszej oferty po nazwisku', rodzaj: 'glos',
    opis: 'Trwa wycena Kowalskiego, a zmiana dotyczy oferty Nowak – bot ma sięgnąć po tamtą ofertę.',
    tekst: 'W ofercie dla Anny Nowak dodaj pięć procent rabatu.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON] }), otwarte: [{ nr: 7, status: 'wyslana', klient: 'Anna Nowak', zl: 10, etap: 'wycena' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'otworz_oferte', o); jest(d.dane.operacja === 'popraw', `operacja „${d.dane.operacja ?? ''}”`, o); jest(d.dane.nr_oferty === 7 || /nowak/i.test(d.dane.kogo ?? ''), 'zła oferta', o); return o; },
  },
  {
    id: 'kopia-oferty', grupa: 'Zmiany w ofercie', tytul: 'Taka sama oferta dla innego klienta', rodzaj: 'glos',
    opis: '„Zrób Zielińskiej taką samą jak Nowak” – wzorem jest oferta Nowak.',
    tekst: 'Zrób pani Zielińskiej taką samą ofertę jak dla Anny Nowak.',
    kontekst: { otwarte: [{ nr: 7, status: 'wyslana', klient: 'Anna Nowak', zl: 10, etap: 'wycena' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'otworz_oferte', o); jest(d.dane.operacja === 'kopia', `operacja „${d.dane.operacja ?? ''}” zamiast kopii`, o); jest(d.dane.nr_oferty === 7 || /nowak/i.test(d.dane.kogo ?? ''), 'zły wzór', o); return o; },
  },
  {
    id: 'pdf-ponownie', grupa: 'Zmiany w ofercie', tytul: 'Przysłanie oferty jeszcze raz', rodzaj: 'glos',
    opis: '„Wyślij mi jeszcze raz ofertę Nowak” – PDF, nie zmiana statusu.',
    tekst: 'Wyślij mi jeszcze raz ofertę Anny Nowak.',
    kontekst: { otwarte: [{ nr: 7, status: 'gotowa', klient: 'Anna Nowak', zl: 10, etap: 'wycena' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'otworz_oferte', o); jest(d.dane.operacja === 'pdf', `operacja „${d.dane.operacja ?? ''}” zamiast pdf`, o); return o; },
  },
  {
    id: 'ustawienie-stale', grupa: 'Ustawienia i klienci', tytul: 'Zmiana na stałe w ustawieniach', rodzaj: 'glos',
    opis: 'Trwa wycena, ale „od teraz” znaczy: dla wszystkich ofert.',
    tekst: 'Od teraz montaż rolet zewnętrznych liczymy dwadzieścia pięć procent.',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON] }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'ustawienie', o); const u = d.dane.ustawienie; jest(u?.co === 'montaz_procent', `ustawienie „${u?.co ?? 'brak'}”`, o); jest(/25/.test(u?.wartosc ?? ''), `wartość „${u?.wartosc ?? ''}”`, o); jest(/zewn|rz/i.test(u?.czego ?? ''), `produkt „${u?.czego ?? 'brak'}”`, o); return o; },
  },
  {
    id: 'ustawienie-cena', grupa: 'Ustawienia i klienci', tytul: 'Nowa cena napędu na stałe', rodzaj: 'glos',
    opis: '„Napęd radiowy od teraz kosztuje 520 zł” – kod napędu i kwota.',
    tekst: 'Napęd radiowy do rolet od teraz kosztuje pięćset dwadzieścia złotych.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'ustawienie', o); const u = d.dane.ustawienie; jest(u?.co === 'cena', `ustawienie „${u?.co ?? 'brak'}”`, o); jest(/naped-radio/i.test(u?.czego ?? ''), `czego: „${u?.czego ?? 'brak'}”`, o); jest(/520/.test(u?.wartosc ?? ''), `wartość „${u?.wartosc ?? ''}”`, o); return o; },
  },
  {
    id: 'dane-klienta', grupa: 'Ustawienia i klienci', tytul: 'Nowy telefon klienta', rodzaj: 'glos',
    opis: 'Zmiana danych w kartotece, bez zakładania nowego klienta.',
    tekst: 'Kowalski ma nowy numer, siedemset, dwieście, trzysta.',
    kontekst: { klienci: [{ name: 'Jan Kowalski', phone: '600 100 200', address: 'Lipowa 5, Kraków' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'dane_klienta', o); jest(/kowalsk/i.test(d.dane.kogo ?? ''), `klient „${d.dane.kogo ?? 'brak'}”`, o); jest(String(d.dane.klient.telefon ?? '').replace(/\D/g, '').includes('700200300'), `telefon „${d.dane.klient.telefon ?? ''}”`, o); return o; },
  },
  {
    id: 'montaz-osoba', grupa: 'Zlecenia i terminy', tytul: 'Montaż z osobą', rodzaj: 'glos',
    opis: '„Pojedzie Tomek” – termin i kto jedzie.',
    tekst: 'Montaż u Kowalskiego w piątek na ósmą, pojedzie Tomek.',
    kontekst: { zespol: ZESPOL, zlecenia: [{ nr: 11, stage: 'gotowe_do_montazu', name: 'Jan Kowalski', title: 'Rolety', pomiar: null, montaz: null }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'termin', o); jest(/tomek/i.test(d.dane.dla ?? ''), `jedzie „${d.dane.dla ?? 'nikt'}” zamiast Tomka`, o); jest(dzienGodz(d.dane.termin_iso) === '18.12 08:00', `termin ${dzienGodz(d.dane.termin_iso) || 'brak'} zamiast 18.12 08:00`, o); return o; },
  },
  {
    id: 'zadanie-zrobione', grupa: 'Zadania', tytul: 'Odhaczenie zadania', rodzaj: 'glos',
    opis: '„Hurtownia załatwiona” – odhacza istniejące zadanie, nie dodaje nowego.',
    tekst: 'Hurtownia załatwiona.',
    kontekst: { zadania: [{ title: 'Zlecić wypłatę', dzien: '2026-12-14', kto: null }, { title: 'Zadzwonić do hurtowni w sprawie prowadnic', dzien: '2026-12-14', kto: null }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'zadanie_zmien', o); jest(d.dane.operacja === 'zrobione', `operacja „${d.dane.operacja ?? ''}”`, o); jest((d.dane.nry_zadan ?? []).join() === '2', `zadania ${(d.dane.nry_zadan ?? []).join(', ') || 'brak'} zamiast 2`, o); return o; },
  },
  {
    id: 'dokumentacja', grupa: 'Zlecenia i terminy', tytul: 'Opis do dokumentacji zlecenia', rodzaj: 'glos',
    opis: '„U Kowalskiego w salonie jest okno łukowe…” – wpis w zleceniu nr 11, nie zadanie i nie wycena.',
    tekst: 'Zapisz u Kowalskiego, że w salonie jest okno łukowe i parapet wystaje pięć centymetrów.',
    kontekst: { zlecenia: [{ nr: 11, stage: 'produkcja', name: 'Jan Kowalski', title: 'Rolety, 3 okna', pomiar: null, montaz: null }, { nr: 12, stage: 'wycena', name: 'Anna Nowak', title: 'Plisy', pomiar: null, montaz: null }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'dokumentacja', o); jest(d.dane.nr_zlecenia === 11, `zlecenie ${d.dane.nr_zlecenia ?? 'brak'} zamiast 11`, o); jest(/łuk/i.test(d.dane.opis ?? ''), 'zgubił opis okna', o); jest(!d.z_cenami, 'zaznaczył ceny, choć ich nie ma', o); return o; },
  },
  {
    id: 'pyt-zdjecia', grupa: 'Pytania do bota', tytul: 'Pytanie: pokaż zdjęcia', rodzaj: 'glos',
    opis: '„Pokaż zdjęcia od Kowalskiego” – bot odsyła dokumentację zlecenia.',
    tekst: 'Pokaż mi zdjęcia od Kowalskiego.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); jest(d.zapytanie?.temat === 'dokumentacja', `temat „${d.zapytanie?.temat}” zamiast dokumentacji`, o); jest(/kowalsk/i.test(d.zapytanie?.klient ?? ''), `klient „${d.zapytanie?.klient || 'brak'}”`, o); return o; },
  },
  // ---------- pytania o dane (bot odpowiada z bazy, nic nie zmienia) ----------
  {
    id: 'pyt-plan', grupa: 'Pytania do bota', tytul: 'Pytanie: co mamy dziś', rodzaj: 'glos',
    opis: '„Co mamy dzisiaj?” – odpowiedź z planem dnia, nie nowe zadanie.',
    tekst: 'Co mamy dzisiaj do zrobienia?',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); const z = d.zapytanie; jest(z?.temat === 'plan' || z?.temat === 'zadania', `temat „${z?.temat}” zamiast planu`, o); jest(!z?.od || z.od === '2026-12-14', `dzień ${z?.od} zamiast 14.12`, o); return o; },
  },
  {
    id: 'pyt-pomiary', grupa: 'Pytania do bota', tytul: 'Pytanie: moje pomiary jutro', rodzaj: 'glos',
    opis: '„Jakie mam pomiary jutro?” – pomiary na 15.12 dla pytającego.',
    tekst: 'Jakie mam jutro pomiary?',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); const z = d.zapytanie; jest(z?.temat === 'pomiary', `temat „${z?.temat}” zamiast pomiarów`, o); jest(z?.od === '2026-12-15', `dzień ${z?.od || 'brak'} zamiast 15.12`, o); return o; },
  },
  {
    id: 'pyt-monterzy', grupa: 'Pytania do bota', tytul: 'Pytanie: monterzy w tym tygodniu', rodzaj: 'glos',
    opis: '„Co mają monterzy w tym tygodniu?” – dział monterów, 14–20.12.',
    tekst: 'Co mają monterzy w tym tygodniu?',
    kontekst: { zespol: ZESPOL },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); const z = d.zapytanie; jest(['montaze', 'plan', 'zadania'].includes(z?.temat ?? ''), `temat „${z?.temat}”`, o); jest(/monter/i.test(z?.kto ?? ''), `kto „${z?.kto || 'brak'}” zamiast monterów`, o); jest(z?.od === '2026-12-14' && (z?.do ?? '') >= '2026-12-18', `zakres ${z?.od}–${z?.do} zamiast 14–20.12`, o); return o; },
  },
  {
    id: 'pyt-oferta', grupa: 'Pytania do bota', tytul: 'Pytanie: ile wyszła oferta', rodzaj: 'glos',
    opis: '„Ile wyszła oferta dla Kowalskiego?” – szczegóły oferty, klient w mianowniku.',
    tekst: 'Ile wyszła oferta dla Kowalskiego?',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); const z = d.zapytanie; jest(z?.temat === 'oferty', `temat „${z?.temat}” zamiast ofert`, o); jest(/kowalsk/i.test(z?.klient ?? ''), `klient „${z?.klient || 'brak'}”`, o); return o; },
  },
  {
    id: 'pyt-etap', grupa: 'Pytania do bota', tytul: 'Pytanie: na jakim etapie zlecenie', rodzaj: 'glos',
    opis: '„Na jakim etapie jest zlecenie Nowaka?” – szczegóły zlecenia.',
    tekst: 'Na jakim etapie jest zlecenie Nowaka?',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); const z = d.zapytanie; jest(z?.temat === 'zlecenia', `temat „${z?.temat}” zamiast zleceń`, o); jest(/nowak/i.test(z?.klient ?? ''), `klient „${z?.klient || 'brak'}”`, o); return o; },
  },
  {
    id: 'pyt-przy-szkicu', grupa: 'Pytania do bota', tytul: 'Pytanie w trakcie wyceny', rodzaj: 'glos',
    opis: 'Otwarta wycena, a szef pyta o pomiary – odpowiedź, nie zmiana oferty.',
    tekst: 'A jakie mam dzisiaj pomiary?',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON] }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); jest(d.zapytanie?.temat === 'pomiary' || d.zapytanie?.temat === 'plan', `temat „${d.zapytanie?.temat}”`, o); return o; },
  },
  {
    id: 'same-sumy', grupa: 'Pomiar i wycena', tytul: 'Umowa z samymi sumami', rodzaj: 'tekst',
    opis: 'Rolety zewnętrzne: łączne m², liczba okien i napędów, bez wymiarów. Kwoty z umowy nie mogą nadpisać cennika.',
    tekst: 'Umowa: sprzedaż i montaż rolet aluminiowych Aluprof Integro do zabudowy, kolor oak turner, z napędami radiowymi z przeciążeniem. Sztuk okien 13, sztuk napędów 16, m2 46. Koszt ogółem 30 800, zaliczka 10 800.',
    sprawdz: (d, k) => {
      const o: string[] = []; akcja(d, 'oferta', o); ile(d, 1, o); const p = d.oferta.pozycje[0];
      jest(kat(k, p?.produkt ?? null).includes('zewnętrzna'), 'to nie roleta zewnętrzna', o); jest(tkan(k, p?.tkanina ?? null).includes('drewno'), 'dąb to kolor drewnopodobny', o);
      jest(p?.razem_m2 === 46 && p?.ilosc === 13 && p?.napedow === 16, `sumy: ${p?.razem_m2 ?? 'brak'} m², ${p?.ilosc ?? 'brak'} okien, ${p?.napedow ?? 'brak'} napędów zamiast 46 / 13 / 16`, o);
      jest(p?.szer_cm == null && p?.wys_cm == null, 'zmyślone wymiary okien', o); jest(p?.dodatki.includes('naped-radio'), 'brak napędu radiowego', o);
      jest(!d.oferta.razem_zl && !p?.cena_zl, 'kwota z umowy zamiast ceny z cennika', o);
      bezBrakow({ ...d, oferta: { ...d.oferta, klient: { ...d.oferta.klient, imie_nazwisko: 'x' } } }, k, o); return o;
    },
  },
  {
    id: 'pyt-dopytanie', grupa: 'Pytania do bota', tytul: 'Dopytanie o pokazaną listę', rodzaj: 'glos',
    opis: 'Po liście ofert: „a ta od Nowaka?” – szczegóły oferty Nowaka.',
    tekst: 'A ta od Nowaka ile wyszła?',
    kontekst: { ostatnieSprawy: [{ kiedy: '09:58', co: 'Pokazałem (pytanie): oferty: nr 12 Anna Nowak; nr 14 Jan Kowalski' }] },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); const z = d.zapytanie; jest(z?.temat === 'oferty', `temat „${z?.temat}”`, o); jest(/nowak/i.test(z?.klient ?? '') || z?.nr === 12, `klient „${z?.klient || 'brak'}”, nr ${z?.nr ?? 'brak'}`, o); return o; },
  },
  {
    id: 'zadanie', grupa: 'Zadania', tytul: 'Zwykłe zadanie', rodzaj: 'glos',
    opis: '„Jutro rano zadzwonić do hurtowni” – to nie oferta.',
    tekst: 'Jutro rano muszę zadzwonić do hurtowni w sprawie prowadnic.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'zadanie', o); jest((d.dane.zadania ?? []).filter(z => z?.tytul).length <= 1, 'rozbił jedną sprawę na kilka zadań', o); jest(dzienGodz(d.dane.termin_iso ?? d.dane.zadania?.[0]?.termin_iso ?? null).startsWith('15.12'), `termin ${dzienGodz(d.dane.termin_iso) || 'brak'} zamiast 15.12`, o); return o; },
  },
  // ---------- szybka wycena bez danych klienta ----------
  {
    id: 'szybka', grupa: 'Szybka wycena', tytul: 'Samo pytanie o cenę', rodzaj: 'glos',
    opis: '„Ile za trzy rolety…?” – szybka wycena bez klienta, nie oferta i nie pytanie o dane.',
    tekst: 'Ile za trzy rolety zewnętrzne sto dwadzieścia na sto pięćdziesiąt, na pilota?',
    sprawdz: (d, k) => { const o: string[] = []; akcja(d, 'szybka_wycena', o); ile(d, 1, o); const p = d.oferta.pozycje[0]; wym(p, 120, 150, 'okna', o); jest(p?.ilosc === 3, `${p?.ilosc} szt. zamiast 3`, o); jest(kat(k, p?.produkt ?? null).includes('zewnętrzna'), 'to nie roleta zewnętrzna', o); jest(p?.dodatki.includes('naped-radio'), 'brak napędu na pilota', o); jest(!p?.tkanina, 'zgadł kolor', o); return o; },
  },
  {
    id: 'szybka-zmiana', grupa: 'Szybka wycena', tytul: 'Pytanie o inny wariant ceny', rodzaj: 'glos',
    opis: '„A na klawisz?” – ta sama wycena z innym napędem.',
    tekst: 'A na klawisz?',
    kontekst: { szybka: { pytanie: null, stan: { pozycje: [poz({ produkt: 'RZ', szer_cm: 120, wys_cm: 150, ilosc: 3, dodatki: ['naped-radio'] })], montaz: null, firma: null, rabat_pct: 0, rabat_zl: 0, vat_reczny: null } } },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'szybka_wycena', o); jest(!d.oferta.nowa, 'zaczął nową wycenę', o); ile(d, 1, o); const p = d.oferta.pozycje[0]; wym(p, 120, 150, 'okna', o); jest(p?.ilosc === 3, `${p?.ilosc} szt. zamiast 3`, o); jest(p?.dodatki.join() === 'naped-klawisz', `napęd „${p?.dodatki.join(', ')}” zamiast na klawisz`, o); return o; },
  },
  {
    id: 'szybka-decyzja', grupa: 'Szybka wycena', tytul: 'Klient się zdecydował po cenie', rodzaj: 'glos',
    opis: 'Po szybkiej wycenie pada nazwisko i telefon – powstaje oferta z tymi samymi oknami.',
    tekst: 'Bierze. Anna Nowak, telefon sześćset sto dwieście.',
    kontekst: { szybka: { pytanie: null, stan: { pozycje: [poz({ produkt: 'RZ', szer_cm: 120, wys_cm: 150, ilosc: 3, dodatki: ['naped-radio'] })], montaz: null, firma: null, rabat_pct: 0, rabat_zl: 0, vat_reczny: null } } },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 1, o); wym(d.oferta.pozycje[0], 120, 150, 'okna', o); jest(/nowak/i.test(d.oferta.klient.imie_nazwisko ?? ''), 'brak nazwiska', o); return o; },
  },
  {
    id: 'szybka-przy-szkicu', grupa: 'Szybka wycena', tytul: 'Pytanie o cenę w otwartej ofercie', rodzaj: 'glos',
    opis: 'Trwa wycena Kowalskiego: „ile wyjdzie z dziesięcioma procentami rabatu?” dotyczy jego oferty.',
    tekst: 'A ile mu wyjdzie z dziesięcioma procentami rabatu?',
    kontekst: { szkic: oferta({ klient: KOWALSKI, pozycje: [SALON], montaz: true }) },
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'oferta', o); ile(d, 1, o); jest(d.oferta.rabat_pct === 10, `rabat ${d.oferta.rabat_pct} zamiast 10`, o); return o; },
  },
  {
    id: 'szybka-szukaj', grupa: 'Szybka wycena', tytul: 'Odszukanie szybkiej wyceny', rodzaj: 'glos',
    opis: '„Był ktoś po wycenę, trzy rolety…” – szuka wśród wycen bez nazwiska.',
    tekst: 'Był tu ktoś tydzień temu po wycenę, trzy rolety sto dwadzieścia na sto pięćdziesiąt.',
    sprawdz: (d) => { const o: string[] = []; akcja(d, 'odpowiedz', o); jest(d.zapytanie?.temat === 'szybkie_wyceny', `temat „${d.zapytanie?.temat}” zamiast szybkich wycen`, o); wym(d.oferta.pozycje[0], 120, 150, 'szukane okna', o); return o; },
  },
];

export interface WynikSprawdzianu { id: string; tytul: string; ok: boolean; problemy: string[]; podsumowanie: string; pytanie: string | null; sekundy: number; pozycje: string[]; koszt?: number | null }

/** Jeden scenariusz (osobne wywołanie z przeglądarki: nie wpadamy w limit czasu funkcji). */
export async function sprawdzJeden(orgId: string, id: string, katalog?: Katalog, model?: string): Promise<WynikSprawdzianu> {
  const c = PRZYPADKI.find(p => p.id === id);
  if (!c) throw new Error('Nie ma takiego scenariusza');
  if (model && !Object.hasOwn(MODELE, model)) throw new Error('Nie ma takiego modelu');
  const k = katalog ?? await wczytajKatalog(orgId);
  const t0 = Date.now();
  const tresc: Tresc[] = [];
  if (c.zdjecie) tresc.push(obraz(await readFile(path.join(process.cwd(), 'assets', 'sprawdzian', c.zdjecie)), 'image/jpeg'));
  tresc.push({ type: 'text', text: tekstDlaAI({ ...pusty(), ...c.kontekst }, { tekst: c.tekst, rodzaj: c.rodzaj }, terazDlaAI(TERAZ)) });
  try {
    const { dane, koszt } = await zapytajAI(katalogDlaAI(k), tresc, model);
    for (const p of dane.oferta.pozycje) p.produkt = kodProduktu(k, p.produkt);   // jak w bocie: pełna nazwa → kod
    const problemy = c.sprawdz(dane, k);
    return {
      id: c.id, tytul: c.tytul, ok: !problemy.length, problemy, koszt, podsumowanie: dane.podsumowanie, pytanie: dane.pytanie, sekundy: Math.round((Date.now() - t0) / 100) / 10,
      pozycje: dane.oferta.pozycje.map(p => `${p.pomieszczenie ?? '?'}: ${p.produkt ?? '?'} ${p.tkanina ?? ''} ${w(p)} ×${p.ilosc ?? '?'}${p.dodatki.length ? ' + ' + p.dodatki.join(', ') : ''}`),
    };
  } catch (e) {
    return { id: c.id, tytul: c.tytul, ok: false, problemy: [`błąd: ${e instanceof Error ? e.message : String(e)}`], podsumowanie: '', pytanie: null, sekundy: Math.round((Date.now() - t0) / 100) / 10, pozycje: [] };
  }
}
