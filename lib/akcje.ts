// Rejestr akcji, które Claude może ZAPROPONOWAĆ, a człowiek ZATWIERDZA (Telegram albo panel).
// Nowa akcja = nowy wpis tutaj (klucz, opis dla Claude, walidacja, podgląd, wykonanie w transakcji). Reszta (bot, panel) działa sama.
// W projekcie docelowym dopisz akcje domenowe, np. nowe_zlecenie, pomiar, montaz, wycena, status_zlecenia.
import { pool, type Tx } from './db.ts';
import { audit, saveTask } from './service.ts';
import { esc } from './telegram.ts';
import { kiedyPl, dzis } from './czas.ts';
import { dopasujKlienta, dopasujOferte, dopasujZlecenie, linieZmian, type Zmiana } from './dopasuj.ts';
import { przygotujUstawienie, wykonajUstawienie, type Krok, type Ustawienie } from './ustawienia-bota.ts';

/** Dane, które Claude wyciąga z wiadomości. Wspólne pola dla wszystkich akcji; brak = null. */
export interface Dane {
  tytul: string | null;
  opis: string | null;
  klient: { imie_nazwisko: string | null; telefon: string | null; adres: string | null; firma?: boolean | null };
  termin_iso: string | null;      // ISO 8601 z przesunięciem strefy
  termin_dokladny: boolean;       // false, gdy godzina przyjęta domyślnie
  czas_min: number | null;
  kwota_zl: number | null;
  pozycje: { nazwa: string; ilosc: number | null; wymiary: string | null; uwagi: string | null }[];
  nr_oferty: number | null;       // dla akcji status
  nr_zlecenia: number | null;
  nowy_status: string | null;
  rodzaj_terminu: string | null;  // dla akcji termin: pomiar / montaz
  zadania?: { tytul: string | null; opis: string | null; termin_iso: string | null; termin_dokladny: boolean; dla?: string | null; pilne?: boolean }[] | null;   // kilka niezależnych zadań z jednej wiadomości
  dla?: string | null;            // dla akcji zadanie: imię osoby albo rola z listy ZESPÓŁ
  pilne?: boolean;                // „priorytetowo”, „pilne”, „na już”
  operacja?: string | null;       // szczegół akcji: patrz OPERACJE
  kogo?: string | null;           // nazwisko klienta, którego sprawy szukamy w bazie, gdy nie ma numeru
  email?: string | null;          // dla akcji dane_klienta
  nry_zadan?: number[] | null;    // numery z listy OTWARTE ZADANIA
  ustawienie?: Ustawienie | null;
  // uzupełnia kod w przygotuj(), nie AI:
  cel_id?: string | null;         // dopasowany rekord (klient, zlecenie, oferta)
  zmiany?: Zmiana[];              // przed → po, do podglądu
  kroki?: Krok[];                 // dla akcji ustawienie
  wybrane_zadania?: { id: string; tytul: string }[];
  dla_kogo?: { id: string | null; role: string | null; name: string } | null;
}
export const OPERACJE = ['', 'popraw', 'dokoncz', 'kopia', 'pdf', 'odwolaj', 'zrobione', 'przeloz', 'przekaz', 'usun'] as const;
type Zad = NonNullable<Dane['zadania']>[number];

/** Zadania z wiadomości: lista (gdy kilka niezależnych) albo jedno z pól tytul/opis/termin. */
export const listaZadan = (d: Dane): Zad[] => (d.zadania ?? []).filter(z => z?.tytul).length > 1
  ? d.zadania!.filter(z => z?.tytul).map(z => ({ ...z, dla: z.dla || d.dla || null, pilne: !!(z.pilne || d.pilne) }))
  : [{ tytul: d.tytul ?? d.zadania?.[0]?.tytul ?? null, opis: d.opis, termin_iso: d.termin_iso ?? d.zadania?.[0]?.termin_iso ?? null, termin_dokladny: d.termin_dokladny,
       dla: d.dla || d.zadania?.[0]?.dla || null, pilne: !!(d.pilne || d.zadania?.[0]?.pilne) }];

const ROLA_PL: Record<string, string[]> = { wlasciciel: ['szef', 'właściciel', 'wlasciciel'], biuro: ['biuro'], zaklad: ['zakład', 'zaklad', 'produkcja'], monter: ['monter', 'montażysta', 'montaż'] };
const bezOgonkow = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').trim();
export const DZIAL_PL: Record<string, string> = { wlasciciel: 'szef', biuro: 'biuro', zaklad: 'cały zakład', monter: 'wszyscy monterzy' };
/** Osoba z zespołu po imieniu („Marek”, „Marek (zakład)”) albo cały dział po roli („zakład”, „monterzy”). Kilka osób o tym imieniu = pytamy. */
export async function znajdzOsobe(c: Tx, orgId: string, kto: string): Promise<{ id: string | null; role: string | null; name: string }> {
  const { rows } = await c.query<{ id: string; name: string; role: string }>(`select id, coalesce(nullif(name, ''), email) as name, role from users where org_id = $1`, [orgId]);
  const k = bezOgonkow(kto.replace(/\(.*\)/, ''));
  const imie = (n: string) => bezOgonkow(n.replace(/\(.*\)/, '')).split(/\s+/)[0];
  let traf = rows.filter(u => bezOgonkow(u.name.replace(/\(.*\)/, '')) === k);
  if (!traf.length) traf = rows.filter(u => imie(u.name) === k.split(/\s+/)[0]);
  // nazwa działu („zakład”, „cały zakład”, „monterzy”): wspólne zadanie dla wszystkich z tą rolą
  const dzial = !traf.length && Object.entries(ROLA_PL).find(([, slowa]) => slowa.some(r => k.replace(/^(caly|cala|wszyscy|wszystkie)\s+/, '').replace(/rzy$/, 'r').startsWith(bezOgonkow(r))))?.[0];
  if (dzial && dzial !== 'wlasciciel') return { id: null, role: dzial, name: DZIAL_PL[dzial] };
  if (dzial) traf = rows.filter(u => u.role === dzial);
  const { UserError } = await import('./service.ts');
  if (!traf.length) throw new UserError(`Nie znam w zespole osoby „${kto}”. Dodaj ją w panelu (Zespół) albo podaj inne imię.`);
  if (traf.length > 1) throw new UserError(`„${kto}” pasuje do kilku osób: ${traf.map(u => u.name).join(', ')}. Napisz, o kogo chodzi.`);
  return { id: traf[0].id, role: null, name: traf[0].name };
}
const dotyczy = (d: Dane) => d.nr_zlecenia ? `🔗 Zlecenie nr ${d.nr_zlecenia}` : d.nr_oferty ? `🔗 Oferta nr ${d.nr_oferty}` : null;
const dlaKogo = (z: Zad) => [z.pilne ? '🔴 <b>PILNE</b>' : null, z.dla ? `👤 dla: <b>${esc(z.dla)}</b>` : null].filter(Boolean).join(' · ') || null;
const kiedyZad = (z: { termin_iso: string | null; termin_dokladny: boolean }) => z.termin_iso ? `🕒 ${esc(kiedyPl(z.termin_iso))}${z.termin_dokladny ? '' : ' (godzina orientacyjna)'}` : null;

const STATUS_OFERTY_PL: Record<string, string> = { wyslana: 'wysłana do klienta', przyjeta: 'przyjęta przez klienta ✅', odrzucona: 'odrzucona przez klienta', oferta_anulowana: 'anulowana (przestaje obowiązywać)' };
const ETAP_PL: Record<string, string> = {
  zapytanie: 'zapytanie', pomiar: 'pomiar', wycena: 'wycena', zaakceptowana: 'zaakceptowana', material_zamowiony: 'materiał zamówiony',
  produkcja: 'produkcja', gotowe_do_montazu: 'gotowe do montażu', zamontowane: 'zamontowane', anulowane: 'anulowane',
};
export const NOWE_STATUSY = [...Object.keys(STATUS_OFERTY_PL), ...Object.keys(ETAP_PL)];

export interface Kontekst { orgId: string; actor: string; userId: string | null; photoIds: string[]; zadania?: { id: string; title: string }[] }   // zadania: w kolejności, w jakiej widziało je AI
export interface Wynik { id?: string; tekst: string }

export interface Akcja {
  /** Jedno zdanie dla Claude: kiedy wybrać tę akcję. */
  opis: string;
  /** Czego brakuje, żeby wykonać (wtedy bot dopyta zamiast proponować). null = komplet. */
  brakuje?: (d: Dane) => string | null;
  /** Przed podglądem: dopasowanie do bazy i sprawdzenie, czy to w ogóle możliwe. Może uzupełnić dane. Zwraca pytanie, gdy trzeba dopytać; UserError = nie da się. */
  przygotuj?: (k: Kontekst, d: Dane) => Promise<string | null>;
  /** Napisy na przyciskach, gdy „Zatwierdź” to za mało (np. zmiana na stałe). */
  przyciski?: [string, string];
  /** Podgląd w Telegramie/panelu (HTML Telegrama: <b>, <i>, bez innych tagów). */
  podglad: (d: Dane) => string;
  wykonaj: (c: Tx, k: Kontekst, d: Dane) => Promise<Wynik>;
}

const linia = (etykieta: string, v: unknown) => (v == null || v === '' ? null : `${etykieta}: ${esc(v)}`);
const szukany = (d: Dane) => d.kogo || d.klient.imie_nazwisko;
/** Podgląd ma pokazać, czyje to zlecenie, także gdy AI podało sam numer. */
const wpiszKlienta = (d: Dane, nazwa: string) => { if (!d.klient.imie_nazwisko && nazwa) d.klient = { ...d.klient, imie_nazwisko: nazwa }; };
const klientTxt = (d: Dane) => [d.klient.imie_nazwisko, d.klient.telefon, d.klient.adres].filter(Boolean).join(', ') || null;

export const AKCJE: Record<string, Akcja> = {
  zadanie: {
    opis: 'Coś do zrobienia przez firmę (zadzwonić, zamówić, sprawdzić), z terminem albo bez. Kilka NIEZALEŻNYCH rzeczy w jednej wiadomości („zamówić materiał, pojechać na firmę, zlecić wypłatę”) = każda osobno w dane.zadania. Gdy zadanie dotyczy klienta / zlecenia z listy ZLECENIA, wpisz nr_zlecenia; gdy oferty z listy OTWARTE OFERTY (a nie ma zlecenia), nr_oferty. Polecenie dla osoby z listy ZESPÓŁ („Marek, zajmij się…”, „niech zakład…”) = zadanie z dla = imię z listy (albo rola); bez terminu = dziś.',
    brakuje: d => (listaZadan(d)[0]?.tytul ? null : 'Co dokładnie trzeba zrobić?'),
    podglad: d => {
      const lz = listaZadan(d);
      if (lz.length > 1) return [`📝 <b>${lz.length} ${lz.length < 5 ? 'zadania' : 'zadań'}:</b>`, ...lz.map((z, i) => `${i + 1}. ${esc(z.tytul)}${dlaKogo(z) ? `\n    ${dlaKogo(z)}` : ''}${z.termin_iso ? `\n    ${kiedyZad(z)}` : ''}${z.opis ? `\n    <i>${esc(z.opis)}</i>` : ''}`), linia('Klient', klientTxt(d)), dotyczy(d)].filter(Boolean).join('\n');
      return [`📝 <b>Zadanie:</b> ${esc(lz[0].tytul)}`, dlaKogo(lz[0]), kiedyZad(lz[0]) ?? `🕒 dziś`, linia('Klient', klientTxt(d)), linia('Szczegóły', lz[0].opis), dotyczy(d)].filter(Boolean).join('\n');
    },
    async wykonaj(c, k, d) {
      const lz = listaZadan(d);
      // podpięcie pod zlecenie / ofertę po numerze (link w panelu)
      const { rows: [zl] } = d.nr_zlecenia ? await c.query(`select id from orders where org_id = $1 and nr = $2`, [k.orgId, d.nr_zlecenia]) : { rows: [] };
      const { rows: [of] } = !zl && d.nr_oferty ? await c.query(`select id, order_id from offers where org_id = $1 and nr = $2`, [k.orgId, d.nr_oferty]) : { rows: [] };
      const powiaz = { order_id: zl?.id ?? of?.order_id ?? null, offer_id: of?.id ?? null };
      // osoby sprawdzamy przed zapisem: nieznane albo dwuznaczne imię = komunikat, nic nie powstaje
      const osoby = new Map<string, { id: string | null; role: string | null; name: string }>();
      for (const z of lz) if (z.dla && !osoby.has(z.dla)) osoby.set(z.dla, await znajdzOsobe(c, k.orgId, z.dla));
      let pierwsze = '';
      for (const z of lz) {
        const day = z.termin_iso ? new Date(z.termin_iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }) : dzis();
        const note = [klientTxt(d) && `Klient: ${klientTxt(d)}`, z.opis].filter(Boolean).join('\n');
        const id = await saveTask(k.orgId, k.actor, {
          title: z.tytul!, note, day, starts_at: z.termin_dokladny ? z.termin_iso : null, duration_min: lz.length > 1 ? null : d.czas_min, ...powiaz,
          assignee_id: z.dla ? osoby.get(z.dla)!.id : null, assignee_role: z.dla ? osoby.get(z.dla)!.role : null, pilne: !!z.pilne,
        }, 'telegram', c);
        pierwsze ||= id;
      }
      if (k.photoIds.length) await c.query(`update files set linked_type = 'task', linked_id = $3 where org_id = $1 and id = any($2::uuid[])`, [k.orgId, k.photoIds, pierwsze]);
      const kto = [...new Set([...osoby.values()].map(o => o.name))];
      return { id: pierwsze, tekst: (lz.length > 1 ? `Dodane do zadań (${lz.length}).` : 'Dodane do zadań.') + (kto.length ? ` Zobaczy: ${kto.join(', ')}.` : '') };
    },
  },

  notatka: {
    opis: 'Ogólna informacja do zapamiętania, NIEZWIĄZANA z klientem ani zleceniem. O kliencie lub zleceniu = dokumentacja.',
    podglad: d => [`🗒 <b>Notatka</b>${d.tytul ? ': ' + esc(d.tytul) : ''}`, linia('Klient', klientTxt(d)), d.opis && esc(d.opis)].filter(Boolean).join('\n'),
    async wykonaj(c, k, d) {
      const body = [d.tytul, klientTxt(d) && `Klient: ${klientTxt(d)}`, d.opis].filter(Boolean).join('\n') || '(zdjęcie)';
      const { rows: [n] } = await c.query('insert into notes (org_id, body, photo_ids, created_by) values ($1,$2,$3,$4) returning id',
        [k.orgId, body, k.photoIds, k.actor]);
      if (k.photoIds.length) await c.query(`update files set linked_type = 'note', linked_id = $3 where org_id = $1 and id = any($2::uuid[])`, [k.orgId, k.photoIds, n.id]);
      await audit(c, k.orgId, k.actor, 'Dodano notatkę', { id: n.id });
      return { id: n.id, tekst: 'Notatka zapisana.' };
    },
  },

  dokumentacja: {
    opis: 'Zdjęcie, plik albo opis do przypięcia do zlecenia klienta, nic do zrobienia i nic do wyceny („zdjęcie okna u Kowalskiego”, „u Nowaka nietypowy łuk, montaż na kątownikach”, „kod do bramy 1234”, zdjęcie po montażu). nr_zlecenia z listy ZLECENIA, a gdy klienta tam nie ma, samo klient.imie_nazwisko. opis = treść do zapisania, bez poleceń dla Ciebie; samo zdjęcie bez podpisu = opis pusty.',
    podglad: d => ['📁 <b>Do dokumentacji zlecenia</b>', linia('Klient', klientTxt(d)), d.opis && esc(d.opis)].filter(Boolean).join('\n'),
    // zapis robi lib/dokumentacja-bot.ts (od razu, z „Cofnij”); tu trafia tylko kliknięcie „Zatwierdź” bez wybranego zlecenia
    async wykonaj() {
      const { UserError } = await import('./service.ts');
      throw new UserError('Wybierz zlecenie, do którego to zapisać.');
    },
  },

  status: {
    opis: 'Zmiana statusu oferty (klient przyjął / odrzucił / wysłana / oferta_anulowana = już nieaktualna) albo etapu zlecenia (materiał zamówiony, produkcja, gotowe do montażu, zamontowane). Wpisz nr_oferty albo nr_zlecenia z list OTWARTE OFERTY / ZLECENIA i nowy_status; gdy sprawy nie ma na listach, samo kogo.',
    brakuje: d => !d.nowy_status ? 'Na jaki status mam zmienić?' : !d.nr_oferty && !d.nr_zlecenia && !szukany(d) ? 'Której oferty albo którego zlecenia to dotyczy (numer albo klient)?' : null,
    async przygotuj(k, d) {
      if (STATUS_OFERTY_PL[d.nowy_status!]) {
        // „Kowalski bierze”: AI mogło podać sam numer zlecenia
        const nr = d.nr_oferty ?? null;
        const z = !nr && d.nr_zlecenia ? await dopasujZlecenie(k.orgId, { nr: d.nr_zlecenia }) : null;
        const klient = z?.jest?.klient || szukany(d);
        const mozna: Record<string, string[]> = { wyslana: ['gotowa', 'przyjeta', 'odrzucona'], przyjeta: ['gotowa', 'wyslana'], odrzucona: ['gotowa', 'wyslana'], oferta_anulowana: ['gotowa', 'wyslana', 'przyjeta', 'odrzucona'] };
        const r = await dopasujOferte(k.orgId, { nr, klient }, mozna[d.nowy_status!], ['gotowa', 'wyslana']);
        if (!r.jest) return r.pytanie;
        d.nr_oferty = r.jest.nr; d.nr_zlecenia = r.jest.zl_nr; wpiszKlienta(d, r.jest.klient);
        return null;
      }
      if (!d.nr_zlecenia && d.nr_oferty) {
        const o = await dopasujOferte(k.orgId, { nr: d.nr_oferty }, ['gotowa', 'wyslana', 'przyjeta', 'odrzucona']);
        d.nr_zlecenia = o.jest?.zl_nr ?? null;
      }
      const r = await dopasujZlecenie(k.orgId, { nr: d.nr_zlecenia, klient: szukany(d) });
      if (!r.jest) return r.pytanie;
      d.nr_zlecenia = r.jest.nr; wpiszKlienta(d, r.jest.klient);
      return null;
    },
    podglad: d => [
      d.nr_oferty && STATUS_OFERTY_PL[d.nowy_status!]
        ? `🔄 <b>Oferta nr ${d.nr_oferty}</b> → ${esc(STATUS_OFERTY_PL[d.nowy_status!])}${d.nowy_status === 'przyjeta' ? '\nZlecenie przejdzie na etap „zaakceptowana”.' : ''}`
        : `🔄 <b>Zlecenie ${d.nr_zlecenia ? `nr ${d.nr_zlecenia}` : `z oferty nr ${d.nr_oferty}`}</b> → ${esc(ETAP_PL[d.nowy_status!] ?? d.nowy_status)}`,
      linia('Klient', klientTxt(d)),
    ].filter(Boolean).join('\n'),
    async wykonaj(c, k, d) {
      const { ustawStatusOferty, ustawEtap } = await import('./rolety.ts');
      const { UserError } = await import('./service.ts');
      if (d.nr_oferty && STATUS_OFERTY_PL[d.nowy_status!]) {
        const { rows: [o] } = await c.query(`select id, order_id from offers where org_id = $1 and nr = $2`, [k.orgId, d.nr_oferty]);
        if (!o) throw new UserError(`Nie ma oferty nr ${d.nr_oferty}.`);
        await ustawStatusOferty(k.orgId, k.actor, o.id, d.nowy_status === 'oferta_anulowana' ? 'anulowana' : d.nowy_status!, c);
        return { id: o.id, tekst: `Oferta nr ${d.nr_oferty}: ${STATUS_OFERTY_PL[d.nowy_status!]}.${d.nowy_status === 'przyjeta' && o.order_id ? ' Zlecenie: zaakceptowana. Następny krok: zamówienie materiału.' : ''}` };
      }
      let nr = d.nr_zlecenia;
      if (!nr && d.nr_oferty) nr = (await c.query(`select o.nr from offers f join orders o on o.id = f.order_id where f.org_id = $1 and f.nr = $2`, [k.orgId, d.nr_oferty])).rows[0]?.nr;
      const { rows: [z] } = await c.query(`select id from orders where org_id = $1 and nr = $2`, [k.orgId, nr]);
      if (!z || !ETAP_PL[d.nowy_status!]) throw new UserError(`Nie ma zlecenia nr ${nr ?? '?'}.`);
      await ustawEtap(k.orgId, k.actor, z.id, d.nowy_status!, c);
      const kolej = ['zapytanie', 'pomiar', 'wycena', 'zaakceptowana', 'material_zamowiony', 'produkcja', 'gotowe_do_montazu', 'zamontowane'];
      const dalej = kolej[kolej.indexOf(d.nowy_status!) + 1];
      return { id: z.id, tekst: `Zlecenie nr ${nr}: ${ETAP_PL[d.nowy_status!]}.${dalej && kolej.includes(d.nowy_status!) ? ` Następny krok: ${ETAP_PL[dalej]}.` : ''}` };
    },
  },
};

Object.assign(AKCJE, {
  zapytanie: {
    opis: 'NOWE zapytanie od klienta, którego zlecenia jeszcze nie ma na liście (dzwonił, chce rolety, trzeba przyjechać na pomiar). termin_iso = termin pomiaru. Bez wymiarów (z wymiarami to oferta).',
    brakuje: d => !d.klient.imie_nazwisko && !d.klient.telefon ? 'Jak się nazywa klient albo jaki ma telefon?'
      : !d.termin_iso ? 'Kiedy pomiar? Podaj dzień i godzinę.' : null,
    podglad: d => [
      `📞 <b>Nowe zapytanie</b>${d.tytul ? ': ' + esc(d.tytul) : ''}`,
      linia('Klient', klientTxt(d)),
      d.termin_iso && `📏 Pomiar: <b>${esc(kiedyPl(d.termin_iso))}</b>${d.termin_dokladny ? '' : ' (godzina orientacyjna)'}`,
      linia('Szczegóły', d.opis),
    ].filter(Boolean).join('\n'),
    async wykonaj(c, k, d) {
      const { znajdzLubDodajKlienta, noweZlecenie, ustawTermin } = await import('./rolety.ts');
      const kl = await znajdzLubDodajKlienta(c, k.orgId, k.actor, d.klient);
      const z = await noweZlecenie(c, k.orgId, k.actor, { client_id: kl.id, title: d.tytul || d.opis || 'Zapytanie', address: d.klient.adres ?? '', stage: 'zapytanie', note: d.opis ?? '' });
      if (d.termin_iso) await ustawTermin(k.orgId, k.actor, z.id, 'pomiar', d.termin_iso, k.userId, c);
      return { id: z.id, tekst: `Zlecenie nr ${z.nr}${d.termin_iso ? `, pomiar ${kiedyPl(d.termin_iso)}` : ''}.` };
    },
  },

  termin: {
    opis: 'Umówienie, przełożenie albo odwołanie pomiaru lub montażu w ISTNIEJĄCYM zleceniu. rodzaj_terminu = pomiar / montaz, nr_zlecenia (z listy ZLECENIA) albo kogo, termin_iso = nowy termin, dla = kto jedzie, gdy padło („pojedzie Tomek”). Zmiana samej osoby: dla bez terminu. Odwołanie bez nowego terminu: operacja=odwolaj.',
    brakuje: d => !d.nr_zlecenia && !szukany(d) ? 'Którego zlecenia dotyczy termin (klient albo numer)?' : !d.rodzaj_terminu ? 'To termin pomiaru czy montażu?' : !d.termin_iso && !d.dla && d.operacja !== 'odwolaj' ? 'Na kiedy? Podaj dzień i godzinę.' : null,
    async przygotuj(k, d) {
      const pole = d.rodzaj_terminu === 'montaz' ? 'montaz_at' : 'pomiar_at';
      const zmiana = d.operacja === 'odwolaj' || !d.termin_iso;   // dotyczy terminu, który już jest
      const r = await dopasujZlecenie(k.orgId, { nr: d.nr_zlecenia, klient: szukany(d) }, z => zmiana && !!z[pole]);
      if (!r.jest) return r.pytanie;
      const { UserError } = await import('./service.ts');
      const byl = r.jest[pole];
      if (zmiana && !byl) throw new UserError(`${r.jest.klient || 'Zlecenie'} (nr ${r.jest.nr}): ${pole === 'montaz_at' ? 'montaż' : 'pomiar'} nie jest jeszcze umówiony.`);
      d.nr_zlecenia = r.jest.nr; wpiszKlienta(d, r.jest.klient);
      d.dla_kogo = d.dla && d.operacja !== 'odwolaj' ? await znajdzOsobe(pool as unknown as Tx, k.orgId, d.dla) : null;
      if (d.dla_kogo && !d.dla_kogo.id) return 'Kto dokładnie pojedzie? Podaj imię jednej osoby.';
      d.zmiany = byl ? [{ co: 'Termin', przed: kiedyPl(byl), po: d.termin_iso ? kiedyPl(d.termin_iso) : d.operacja === 'odwolaj' ? 'odwołany' : 'bez zmian' }] : [];
      return null;
    },
    podglad: d => d.operacja === 'odwolaj' ? [
      `📅 <b>Odwołać ${d.rodzaj_terminu === 'montaz' ? 'montaż' : 'pomiar'}</b> – zlecenie nr ${d.nr_zlecenia}`,
      d.zmiany?.[0] && `Był: ${esc(d.zmiany[0].przed)}. Zniknie z planu, zlecenie zostaje.`,
      linia('Klient', klientTxt(d)),
    ].filter(Boolean).join('\n') : [
      `📅 <b>${d.rodzaj_terminu === 'montaz' ? 'Montaż' : 'Pomiar'}</b> – zlecenie nr ${d.nr_zlecenia}`,
      d.termin_iso && `🕒 <b>${esc(kiedyPl(d.termin_iso))}</b>${d.termin_dokladny ? '' : ' (godzina orientacyjna)'}`,
      d.termin_iso && d.zmiany?.[0] && `Wcześniej: ${esc(d.zmiany[0].przed)}`,
      d.dla_kogo && `👤 Jedzie: <b>${esc(d.dla_kogo.name)}</b>`,
      linia('Klient', klientTxt(d)),
    ].filter(Boolean).join('\n'),
    async wykonaj(c, k, d) {
      const { ustawTermin } = await import('./rolety.ts');
      const { UserError } = await import('./service.ts');
      const { rows: [z] } = await c.query(`select id, pomiar_at, pomiar_user, montaz_at, montaz_user from orders where org_id = $1 and nr = $2 for update`, [k.orgId, d.nr_zlecenia]);
      if (!z) throw new UserError(`Nie ma zlecenia nr ${d.nr_zlecenia}.`);
      const montaz = d.rodzaj_terminu === 'montaz', co = montaz ? 'Montaż' : 'Pomiar';
      if (d.operacja === 'odwolaj') {
        await ustawTermin(k.orgId, k.actor, z.id, d.rodzaj_terminu!, null, null, c);
        return { id: z.id, tekst: `${co} odwołany. Gdy klient poda nowy termin, napisz mi go.` };
      }
      // osoba: podana teraz, potem dotychczasowa; na pomiar bez wskazania jedzie ten, kto pisze
      const kto = d.dla_kogo?.id ?? (montaz ? z.montaz_user : z.pomiar_user) ?? (montaz ? null : k.userId);
      const kiedy = d.termin_iso ?? new Date(montaz ? z.montaz_at : z.pomiar_at).toISOString();
      await ustawTermin(k.orgId, k.actor, z.id, d.rodzaj_terminu!, kiedy, kto, c);
      return { id: z.id, tekst: `${co} zapisany: ${kiedyPl(kiedy)}.${d.dla_kogo ? ` Jedzie: ${d.dla_kogo.name}.` : ''}` };
    },
  },

  dane_klienta: {
    opis: 'Zmiana danych klienta, który już jest w systemie („Kowalski ma nowy telefon”, „zmień adres Nowaka”, „to jednak firma”). kogo = kogo zmieniamy (dotychczasowe nazwisko), w dane.klient TYLKO nowe wartości, email = nowy e-mail. Gdy dane dotyczą OTWARTEJ OFERTY, to akcja oferta.',
    brakuje: d => !szukany(d) ? 'O którego klienta chodzi?' : null,
    async przygotuj(k, d) {
      const r = await dopasujKlienta(k.orgId, szukany(d));
      if (!r.jest) return r.pytanie;
      const s = r.jest, n = d.klient;
      d.cel_id = s.id; d.kogo = s.name;
      const { telNorm } = await import('./wycena.ts');
      d.zmiany = [];
      if (n.imie_nazwisko && n.imie_nazwisko !== s.name && !tenSam(n.imie_nazwisko, s.name)) d.zmiany.push({ co: 'Nazwa', przed: s.name, po: n.imie_nazwisko });
      if (n.telefon && telNorm(n.telefon) !== telNorm(s.phone)) d.zmiany.push({ co: 'Telefon', przed: s.phone, po: n.telefon });
      if (n.adres && n.adres !== s.address) d.zmiany.push({ co: 'Adres', przed: s.address, po: n.adres });
      if (d.email && d.email !== s.email) d.zmiany.push({ co: 'E-mail', przed: s.email, po: d.email });
      if (n.firma != null && n.firma !== s.firma) d.zmiany.push({ co: 'Rodzaj', przed: s.firma ? 'firma' : 'osoba prywatna', po: n.firma ? 'firma' : 'osoba prywatna' });
      return d.zmiany.length ? null : `Co zmienić u klienta ${s.name}? Podaj nowy telefon, adres, e-mail albo nazwę.`;
    },
    podglad: d => [`👤 <b>Zmiana danych klienta:</b> ${esc(d.kogo)}`, ...linieZmian(d.zmiany ?? []), 'Zatwierdzone wcześniej oferty zostają bez zmian.'].join('\n'),
    async wykonaj(c, k, d) {
      const { zapiszKlienta } = await import('./rolety.ts');
      const { UserError } = await import('./service.ts');
      const { rows: [s] } = await c.query('select id, name, phone, email, address, note, firma from clients where id = $1 and org_id = $2 for update', [d.cel_id, k.orgId]);
      if (!s) throw new UserError('Nie ma już takiego klienta.');
      const nowe = Object.fromEntries((d.zmiany ?? []).map(z => [z.co, z.po]));
      await zapiszKlienta(k.orgId, k.actor, { id: s.id, note: s.note, name: nowe.Nazwa ?? s.name, phone: nowe.Telefon ?? s.phone, address: nowe.Adres ?? s.address, email: nowe['E-mail'] ?? s.email, firma: nowe.Rodzaj ? nowe.Rodzaj === 'firma' : s.firma }, c);
      // otwarte zlecenia pod starym adresem jadą pod nowy, a szkice ofert dostają nowe dane
      if (nowe.Adres) await c.query(`update orders set address = $3, updated_at = now() where org_id = $1 and client_id = $2 and stage not in ('zamontowane', 'anulowane') and (address = '' or address = $4)`, [k.orgId, s.id, nowe.Adres, s.address]);
      const latka = { ...(nowe.Nazwa && { imie_nazwisko: nowe.Nazwa }), ...(nowe.Telefon && { telefon: nowe.Telefon }), ...(nowe.Adres && { adres: nowe.Adres }), ...(nowe.Rodzaj && { firma: nowe.Rodzaj === 'firma' }) };
      await c.query(`update offers set klient = klient || $3::jsonb, updated_at = now() where org_id = $1 and client_id = $2 and status = 'szkic'`, [k.orgId, s.id, JSON.stringify(latka)]);
      return { id: s.id, tekst: 'Dane klienta zapisane.' };
    },
  },

  zadanie_zmien: {
    opis: 'Zmiana ISTNIEJĄCYCH zadań z listy OTWARTE ZADANIA: operacja=zrobione („hurtownia załatwiona”), przeloz (termin_iso = nowy termin), przekaz (dla = komu), usun („jednak nieaktualne”). nry_zadan = numery z tej listy.',
    brakuje: d => !d.nry_zadan?.length ? 'Którego zadania to dotyczy? Napisz kilka słów z jego nazwy.' : !['zrobione', 'przeloz', 'przekaz', 'usun'].includes(d.operacja ?? '') ? 'Co zrobić z tym zadaniem: zrobione, przełożyć, przekazać czy usunąć?'
      : d.operacja === 'przeloz' && !d.termin_iso ? 'Na kiedy przełożyć?' : d.operacja === 'przekaz' && !d.dla ? 'Komu przekazać?' : null,
    async przygotuj(k, d) {
      d.wybrane_zadania = [...new Set(d.nry_zadan)].map(n => k.zadania?.[n - 1]).filter(z => !!z).map(z => ({ id: z.id, tytul: z.title }));
      if (!d.wybrane_zadania.length) return 'Nie znalazłem takiego zadania. Napisz kilka słów z jego nazwy.';
      d.dla_kogo = d.operacja === 'przekaz' ? await znajdzOsobe(pool as unknown as Tx, k.orgId, d.dla!) : null;
      return null;
    },
    podglad: d => [
      `📝 <b>${{ zrobione: 'Zrobione', przeloz: 'Przełożyć', przekaz: 'Przekazać', usun: 'Usunąć' }[d.operacja!]}:</b>`,
      ...(d.wybrane_zadania ?? []).map(z => `• ${esc(z.tytul)}`),
      d.operacja === 'przeloz' && `🕒 na <b>${esc(d.termin_dokladny ? kiedyPl(d.termin_iso!) : dzienPl(d.termin_iso!))}</b>`,
      d.dla_kogo && `👤 dla: <b>${esc(d.dla_kogo.name)}</b>`,
    ].filter(Boolean).join('\n'),
    async wykonaj(c, k, d) {
      const { deleteTask, setTaskDone } = await import('./service.ts');
      for (const { id } of d.wybrane_zadania ?? []) {
        if (d.operacja === 'zrobione') await setTaskDone(k.orgId, k.actor, id, true, c);
        else if (d.operacja === 'usun') await deleteTask(k.orgId, k.actor, id, c);
        else if (d.operacja === 'przeloz') await c.query(`update tasks set day = $3, starts_at = $4, updated_at = now() where id = $1 and org_id = $2`, [id, k.orgId, dzis(new Date(d.termin_iso!)), d.termin_dokladny ? d.termin_iso : null]);
        else await c.query(`update tasks set assignee_id = $3, assignee_role = $4, updated_at = now() where id = $1 and org_id = $2`, [id, k.orgId, d.dla_kogo?.id ?? null, d.dla_kogo?.id ? null : d.dla_kogo?.role ?? null]);
        if (d.operacja === 'przeloz' || d.operacja === 'przekaz') await audit(c, k.orgId, k.actor, 'Zmieniono zadanie', { id, operacja: d.operacja });
      }
      const ile = d.wybrane_zadania?.length ?? 0;
      return { id: d.wybrane_zadania?.[0]?.id, tekst: { zrobione: ile > 1 ? 'Odhaczone.' : 'Odhaczone jako zrobione.', usun: 'Usunięte z listy.', przeloz: 'Termin zmieniony.', przekaz: 'Przekazane.' }[d.operacja!] ?? 'Zapisane.' };
    },
  },

  ustawienie: {
    opis: 'Zmiana STAŁYCH ustawień firmy, dla wszystkich kolejnych ofert, TYLKO gdy padło „od teraz”, „zawsze”, „na stałe”, „domyślnie”, „w ustawieniach”, „w cenniku” albo mowa o wszystkich ofertach. Bez takich słów zmiana dotyczy jednej oferty (akcja oferta).',
    przyciski: ['✅ Tak, zmień na stałe', '✖️ Nie zmieniaj'],
    async przygotuj(k, d) {
      await tylkoWlasciciel(pool, k);
      const p = await przygotujUstawienie(k.orgId, d.ustawienie ?? { co: null, czego: null, wartosc: null }, d.klient.firma ?? null);
      if (p.pytanie !== undefined) return p.pytanie;
      d.kroki = p.kroki; d.zmiany = p.zmiany.filter(z => z.przed !== z.po);
      const { UserError } = await import('./service.ts');
      if (!d.zmiany.length) throw new UserError(`Już tak jest ustawione. ${p.zmiany.map(z => `${z.co}: ${z.po}`).join('; ')}.`);
      return null;
    },
    podglad: d => ['⚙️ <b>Zmiana na stałe w ustawieniach firmy</b>', ...linieZmian(d.zmiany ?? []), '', 'Dotyczy wszystkich nowych wycen i otwartych szkiców. Kwoty w zatwierdzonych ofertach się nie zmienią.'].join('\n'),
    async wykonaj(c, k, d) {
      await tylkoWlasciciel(c, k);
      await wykonajUstawienie(c, k.orgId, k.actor, d.kroki ?? []);
      return { tekst: 'Ustawienie zmienione na stałe.' };
    },
  },
} satisfies Record<string, Akcja>);

const dzienPl = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', weekday: 'long', day: 'numeric', month: 'numeric' });
/** Samo „Kowalski” albo „Kowalskiego” wpisane jako nowa nazwa to nadal Jan Kowalski, a nie zmiana nazwiska. */
const tenSam = (a: string, b: string) => { const w = (t: string) => bezOgonkow(t).split(/\s+/); return w(a).every(x => w(b).some(y => x === y || (/(ego|emu|iej|owi)$/.test(x) && y.slice(0, -2) === x.slice(0, y.length - 2)))); };
/** Ustawienia firmy zmienia tylko właściciel, tak samo jak w panelu (propozycję może kliknąć też biuro). */
async function tylkoWlasciciel(db: Pick<Tx, 'query'> | typeof pool, k: Kontekst) {
  const { rows: [u] } = await (db as Tx).query('select role from users where id = $1 and org_id = $2', [k.userId, k.orgId]);
  const { UserError } = await import('./service.ts');
  if (u?.role !== 'wlasciciel') throw new UserError('Ustawienia firmy może zmienić tylko właściciel.');
}

export const KLUCZE_AKCJI = Object.keys(AKCJE);
