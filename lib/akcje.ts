// Rejestr akcji, które Claude może ZAPROPONOWAĆ, a człowiek ZATWIERDZA (Telegram albo panel).
// Nowa akcja = nowy wpis tutaj (klucz, opis dla Claude, walidacja, podgląd, wykonanie w transakcji). Reszta (bot, panel) działa sama.
// W projekcie docelowym dopisz akcje domenowe, np. nowe_zlecenie, pomiar, montaz, wycena, status_zlecenia.
import type { Tx } from './db.ts';
import { audit, saveTask } from './service.ts';
import { esc } from './telegram.ts';
import { kiedyPl, dzis } from './czas.ts';

/** Dane, które Claude wyciąga z wiadomości. Wspólne pola dla wszystkich akcji; brak = null. */
export interface Dane {
  tytul: string | null;
  opis: string | null;
  klient: { imie_nazwisko: string | null; telefon: string | null; adres: string | null };
  termin_iso: string | null;      // ISO 8601 z przesunięciem strefy
  termin_dokladny: boolean;       // false, gdy godzina przyjęta domyślnie
  czas_min: number | null;
  kwota_zl: number | null;
  pozycje: { nazwa: string; ilosc: number | null; wymiary: string | null; uwagi: string | null }[];
}

export interface Kontekst { orgId: string; actor: string; userId: string | null; photoIds: string[] }
export interface Wynik { id?: string; tekst: string }

export interface Akcja {
  /** Jedno zdanie dla Claude: kiedy wybrać tę akcję. */
  opis: string;
  /** Czego brakuje, żeby wykonać (wtedy bot dopyta zamiast proponować). null = komplet. */
  brakuje?: (d: Dane) => string | null;
  /** Podgląd w Telegramie/panelu (HTML Telegrama: <b>, <i>, bez innych tagów). */
  podglad: (d: Dane) => string;
  wykonaj: (c: Tx, k: Kontekst, d: Dane) => Promise<Wynik>;
}

const linia = (etykieta: string, v: unknown) => (v == null || v === '' ? null : `${etykieta}: ${esc(v)}`);
const klientTxt = (d: Dane) => [d.klient.imie_nazwisko, d.klient.telefon, d.klient.adres].filter(Boolean).join(', ') || null;

export const AKCJE: Record<string, Akcja> = {
  zadanie: {
    opis: 'Coś do zrobienia przez firmę (zadzwonić, zamówić, sprawdzić), z terminem albo bez.',
    brakuje: d => (d.tytul ? null : 'Co dokładnie trzeba zrobić?'),
    podglad: d => [
      `📝 <b>Zadanie:</b> ${esc(d.tytul)}`,
      d.termin_iso && `🕒 ${esc(kiedyPl(d.termin_iso))}${d.termin_dokladny ? '' : ' (godzina orientacyjna)'}`,
      linia('Klient', klientTxt(d)),
      linia('Szczegóły', d.opis),
    ].filter(Boolean).join('\n'),
    async wykonaj(c, k, d) {
      const day = d.termin_iso ? new Date(d.termin_iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }) : dzis();
      const note = [klientTxt(d) && `Klient: ${klientTxt(d)}`, d.opis].filter(Boolean).join('\n');
      const id = await saveTask(k.orgId, k.actor, {
        title: d.tytul!, note, day, starts_at: d.termin_dokladny ? d.termin_iso : null, duration_min: d.czas_min,
      }, 'telegram', c);
      if (k.photoIds.length) await c.query(`update files set linked_type = 'task', linked_id = $3 where org_id = $1 and id = any($2::uuid[])`, [k.orgId, k.photoIds, id]);
      return { id, tekst: 'Dodane do zadań.' };
    },
  },

  notatka: {
    opis: 'Informacja do zapamiętania bez konkretnego działania (np. opis sytuacji u klienta, zdjęcie do archiwum).',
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
};

export const KLUCZE_AKCJI = Object.keys(AKCJE);
