'use client';
// Wspólne elementy panelu: typy danych z /api/panel, kontekst akcji, przyciski z loaderem, formaty dat i kwot.
import { createContext, useContext, useEffect, useState, type RefObject } from 'react';
import { pytanieUsun, type Rodzaj } from '../lib/usuwanie-tekst.ts';

// ---------- typy ----------
export interface Task { id: string; title: string; note: string; day: string; starts_at: string | null; duration_min?: number | null; done_at: string | null; done_by: string | null; source: string; auto_key: string | null; assignee_name: string | null; assignee_id?: string | null; assignee_role?: string | null; done_name?: string | null; pilne?: boolean; order_id?: string | null; offer_id?: string | null; zl_nr?: number | null; zl_klient?: string; of_nr?: number | null; of_status?: string; of_klient?: string }
export interface Proposal { id: string; input_kind: string; input_text: string; photo_ids: string[]; action: string; data: any; summary: string; status: 'czeka' | 'zatwierdzona' | 'odrzucona' | 'blad'; error: string | null; decided_by: string | null; decided_at: string | null; created_at: string; author: string | null }
export interface Alert { id: string; kind: string; title: string; info?: { blad?: string }; created_at: string; seen_at: string | null }
export interface Member { id: string; email: string; name: string; role: string; last_login: string | null; link_valid_to: string | null; z_innej_firmy: boolean }
export interface Chat { chat_id: string; tg_name: string; name: string; email: string; created_at: string }
export interface Pozycja { pomieszczenie: string | null; produkt: string | null; tkanina: string | null; szer_cm: number | null; wys_cm: number | null; ilosc: number | null; dodatki: string[]; uwagi: string | null; cena_reczna?: number | null; cena_brutto?: number | null; razem_m2?: number | null; napedow?: number | null }
export interface Kwoty { cena_jedn: number; razem: number; razem_brutto: number | null; vat?: number; ile?: string }
export interface WynikPoz { z_sum?: { m2: number }; ile?: string; napedy?: (Kwoty & { code: string; name: string })[]; bez_napedu?: Kwoty; m2?: { liczone: number; z_wymiarow: number }; nazwa: string; opis: string; ilosc: number; cena_bazowa: number | null; dodatki: { code: string; name: string; kwota: number }[]; cena_jedn: number | null; razem: number | null; vat?: number; zrodlo: string; reczna: boolean; braki: string[]; uwagi: string[] }
export interface Gwarancja { nazwa: string; lata: number; kiedy: 'naped' | 'montaz' | 'zawsze' }
export interface Montaz { ilosc: number; cena: number | null; razem: number; razem_brutto?: number; pct?: number[] }
export interface Wyliczenie { z_sum?: boolean; gwarancje?: Gwarancja[]; pozycje: WynikPoz[]; montaz: Montaz | null; montaz_w_cenie?: number; m2?: { liczone: number; z_wymiarow: number } | null; netto_przed_rabatem: number; rabat: number; rabat_brutto?: number; netto: number; vat: number; brutto: number; stawki?: { stawka: number; netto: number; vat: number; brutto: number }[]; koszt: number | null; marza: number | null; do_uzupelnienia: number; braki: string[]; kompletna: boolean }
export interface Klient { imie_nazwisko: string | null; telefon: string | null; adres: string | null; firma?: boolean | null }
export interface Oferta {
  id: string; nr: number | null; status: 'szkic' | 'gotowa' | 'wyslana' | 'przyjeta' | 'odrzucona' | 'anulowana'; order_id: string | null; client_id: string | null;
  klient: Klient; pozycje: Pozycja[]; montaz: boolean | null; rabat_pct: number; rabat_zl: number; vat_pct: number; vat_reczny: number | null; wazna_dni: number | null; uwagi: string; wyliczenie: Wyliczenie;
  pytanie: string | null; rozmowa: { kto: string; rodzaj: string; tekst: string; at: string }[]; photo_ids: string[]; z_telegrama: boolean;
  created_at: string; updated_at: string; approved_at: string | null; approved_by: string | null; status_at: string; autor: string | null; zlecenie_nr: number | null;
}
export interface Zlecenie { id: string; nr: number; title: string; address: string; stage: string; stage_changed_at: string; note: string; created_at: string; updated_at: string; client_id: string | null; client_name: string | null; client_phone: string | null; oferty: { id: string; nr: number | null; status: string; brutto: number | null }[] | null; zdjecia: number; opisy: number;
  historia_ofert: { id: string; nr: number | null; status: string; brutto: number | null; created_at: string; approved_at: string | null; status_at: string; autor: string | null; z_telegrama: boolean; zastepuje: number | null }[];
  pomiar_at: string | null; pomiar_user: string | null; montaz_at: string | null; montaz_user: string | null;
  pozycje: { nazwa: string; opis: string; ilosc: number; dodatki: string[] }[] }
export interface Osoba { id: string; name: string; role: string }
export const ROLE_PL: Record<string, string> = { wlasciciel: 'właściciel', biuro: 'biuro', zaklad: 'zakład', monter: 'monter' };
export const ROLE_OPIS: Record<string, string> = { wlasciciel: 'wszystko', biuro: 'wszystko poza ustawieniami i zespołem', zaklad: 'produkcja, bez cen', monter: 'montaże, bez cen' };
export interface KlientRow { id: string; name: string; phone: string; email: string; address: string; note: string; firma: boolean; created_at: string; zlecenia: number; ostatnie: string | null; obrot: number }
export interface Cennik {
  lists: { id: string; supplier: string; name: string; valid_from: string | null; narzut_pct: number; rabat_pct: number; ceny_z_vat: number | null; montaz_w_cenie: boolean; klient_brutto: boolean; montaz_pct: number | null; ceny_sprzedazy: boolean; vat_osoba: number | null; vat_firma: number | null; active: boolean; source: string; produkty: number }[];
  products: { id: string; price_list_id: string; code: string; name: string; category: string; tryb: 'siatka' | 'm2' | 'szt'; notes: string; min_m2: number | null; min_w: number | null; max_w: number | null; min_h: number | null; max_h: number | null; reczne: number; niepewne: number }[];
  fabrics: { price_list_id: string; code: string; name: string; grupa: string; products: string[]; max_w: number | null }[];
  extras: { id: string; price_list_id: string | null; product_id: string | null; code: string; name: string; rodzaj: string; wartosc: number | null; wartosc_reczna: number | null; usluga: boolean; progi: [number, number][] | null; wybor: string | null; auto_od: number | null }[];
}
export interface SzybkaWycena { id: string; opis: { tytul: string; szczegoly: string }[]; brutto: number; wyceniona_at: string; zniknie_at: string }
export interface Data {
  szybkie: SzybkaWycena[];
  settings: { firm_name: string; address: string; phone: string; test_mode: boolean; ai_enabled: boolean; vat_pct: number; oferta_wazna_dni: number; oferta_stopka: string; gwarancje: Gwarancja[]; narzedzia_test: boolean };
  tasks: Task[]; proposals: Proposal[]; alerts: Alert[]; owner: boolean;
  oferty: Oferta[]; zlecenia: Zlecenie[]; klienci: KlientRow[]; cennik: Cennik;
  user: { id: string; email: string; name: string; role: string; org: string; org_id: string };
  firmy: { org_id: string; name: string }[]; telegram_inna_firma: string | null;
  team: Member[]; chats: Chat[]; zdjecia: Record<string, string>; ludzie: Osoba[];
}
export type Tab = 'dzis' | 'zadania' | 'oferty' | 'zlecenia' | 'klienci' | 'cennik' | 'propozycje' | 'zespol' | 'ustawienia' | 'wiecej';
export type Act = (key: string, action: string, payload: unknown, o?: { ok?: string; quiet?: boolean }) => Promise<any>;

// ---------- czas i kwoty (Europe/Warsaw niezależnie od strefy przeglądarki) ----------
export const TZ = 'Europe/Warsaw';
export const dzis = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
export const godz = (iso: string) => new Date(iso).toLocaleTimeString('pl-PL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const kiedy = (iso: string) => new Date(iso).toLocaleString('pl-PL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const data = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { timeZone: TZ, day: 'numeric', month: '2-digit', year: 'numeric' });
export function temu(iso: string) {
  const m = Math.round((Date.now() - +new Date(iso)) / 60e3);
  return m < 1 ? 'przed chwilą' : m < 60 ? `${m} min temu` : m < 1440 ? `${Math.round(m / 60)} godz. temu` : m < 2880 ? 'wczoraj' : m < 43200 ? `${Math.round(m / 1440)} dni temu` : data(iso);
}
export const zl = (n: number | null | undefined, frac = true) => n == null ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: frac ? 2 : 0, useGrouping: 'always' } as Intl.NumberFormatOptions).format(n) + ' zł';
export const nrOferty = (o: Pick<Oferta, 'nr' | 'approved_at'>) => o.nr ? `${o.nr}/${(o.approved_at ?? '').slice(0, 4)}` : 'szkic';

// firma, której dane pokazuje ta karta; serwer odrzuca zapis, gdy sesję przełączono w międzyczasie na inną
let firma = '';
export const ustawFirme = (id: string) => { firma = id; };

export async function api(action: string, payload: unknown) {
  const r = await fetch('/api/panel/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(firma ? { 'x-firma': firma } : {}) }, body: JSON.stringify(payload ?? {}) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/login'; throw new Error('Zaloguj się.'); }
  if (!r.ok) throw new Error(d.blad ?? 'Nie udało się.');
  return d;
}

// ---------- kontekst i drobne komponenty ----------
export interface Ask { title: string; text?: string; yes: string; no?: string; bad?: boolean; word?: string; onYes: () => void }
export const P = createContext<{ busy: Set<string>; act: Act; ask: (a: Ask) => void; toast: (t: string, bad?: boolean) => void; go: (t: Tab, id?: string) => void; sel: string | null; niezapisane: RefObject<boolean> }>(null!);
export const useP = () => useContext(P);
export const Spin = () => <span className="spin" aria-hidden />;
export function Btn({ k, cls = '', children, disabled, onClick, title }: { k?: string; cls?: string; children: React.ReactNode; disabled?: boolean; onClick: () => void; title?: string }) {
  const { busy } = useP();
  const b = !!k && busy.has(k);
  return <button type="button" className={'btn ' + cls + (b ? ' busy' : '')} disabled={disabled || b} aria-busy={b} onClick={onClick} title={title}>{b && <Spin />}{children}</button>;
}

/** „Usuń” na dole karty (tylko właściciel): najpierw pyta serwer, co zniknie, potem człowieka. */
export function UsunNaStale({ rodzaj, id, tytul, napis, ok, poUsunieciu }: { rodzaj: Rodzaj; id: string; tytul: string; napis: string; ok: string; poUsunieciu: () => void }) {
  const { act, ask, busy } = useP();
  const k = 'usun' + id;
  return <button type="button" className="dz-lnk of-usun" disabled={busy.has(k)} onClick={async () => {
    const z = await act(k, 'usun-podglad', { rodzaj, id });
    if (z) ask({ title: tytul, text: pytanieUsun(rodzaj, z, n => zl(n, false)), yes: 'Usuń na stałe', no: 'Zostaw', bad: true, onYes: async () => { if (await act(k, 'usun', { rodzaj, id }, { ok })) poUsunieciu(); } });
  }}>{napis}</button>;
}

/** Pole liczbowe: przyjmuje przecinek i kropkę, a wpisany tekst („120,”) zostaje w polu, dopóki ktoś pisze. */
const naLiczbe = (t: string) => t === '' || t === '.' || t === ',' ? null : Number(t.replace(',', '.'));
const naTekst = (v: number | null | undefined) => v == null ? '' : String(v).replace('.', ',');
export function PoleLiczba({ value, onChange, calkowita, ...r }: { value: number | null | undefined; onChange: (v: number | null) => void; calkowita?: boolean; disabled?: boolean; placeholder?: string; className?: string }) {
  const [t, setT] = useState(naTekst(value));
  useEffect(() => { if (naLiczbe(t) !== (value ?? null)) setT(naTekst(value)); }, [value]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <input {...r} className={r.className ?? 'in'} inputMode={calkowita ? 'numeric' : 'decimal'} value={t} onChange={e => {
    let n = e.target.value.replace(calkowita ? /\D/g : /[^\d.,]/g, '');
    const i = n.search(/[.,]/);
    if (i >= 0) n = n.slice(0, i + 1) + n.slice(i + 1).replace(/[.,]/g, '');
    setT(n); onChange(naLiczbe(n));
  }} />;
}

/** Zmiana etapu zlecenia. „Zamontowane” zamyka zlecenie, więc najpierw pytamy. */
export function useZmienEtap() {
  const { act, ask } = useP();
  return (z: Pick<Zlecenie, 'id' | 'nr' | 'client_name'>, stage: string, klucz = 'et' + z.id) => {
    const zmien = () => act(klucz, 'zlecenie-etap', { id: z.id, stage }, { ok: `Etap: ${ETAP_PL[stage]}` });
    if (stage !== 'zamontowane') return void zmien();
    ask({ title: `Zamontowane u: ${z.client_name ?? 'zlecenie nr ' + z.nr}?`, text: 'Zlecenie zniknie z listy do zrobienia. Pomyłkę można cofnąć.', yes: 'Tak, zamontowane', no: 'Jeszcze nie', onYes: zmien });
  };
}

export const ETAPY: [string, string][] = [
  ['zapytanie', 'zapytanie'], ['pomiar', 'pomiar'], ['wycena', 'wycena'], ['zaakceptowana', 'zaakceptowana'], ['material_zamowiony', 'materiał zamówiony'],
  ['produkcja', 'produkcja'], ['gotowe_do_montazu', 'gotowe do montażu'], ['zamontowane', 'zamontowane'], ['anulowane', 'anulowane'],
];
export const ETAP_PL = Object.fromEntries(ETAPY);
export const STATUS_OFERTY: Record<string, string> = { szkic: 'szkic', gotowa: 'gotowa', wyslana: 'wysłana', przyjeta: 'przyjęta', odrzucona: 'odrzucona', anulowana: 'anulowana' };

/** Czy obok listy mieści się karta (układ na komputer). */
export function useSzeroki() {
  const [s, setS] = useState(false);
  useEffect(() => { const m = matchMedia('(min-width:1001px)'), f = () => setS(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return s;
}
