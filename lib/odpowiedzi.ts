// Bot odpowiada na pytania o dane firmy („co mamy dziś”, „ile wyszła oferta Kowalskiego”, „na jakim etapie Nowak”).
// AI tylko rozpoznaje, O CO pytano (temat, daty, osoba, klient, numer, status). Wszystkie liczby, ceny i terminy biorą się z bazy.
// Nic tu nie zmienia danych, więc odpowiedź idzie od razu, bez „Zatwierdź”.
import { q, pool } from './db.ts';
import { esc } from './telegram.ts';
import { znajdzOsobe, DZIAL_PL } from './akcje.ts';
import { UserError } from './service.ts';
import { ETAP_PL } from './rolety.ts';
import { numerOferty } from './oferta-pdf.ts';
import { montazWCenie, opisM2, opisRabatu } from './wycena.ts';
import { listaWpisow } from './dokumentacja.ts';
import { signedUrls } from './storage.ts';

export const TEMATY = ['plan', 'pomiary', 'montaze', 'zadania', 'oferty', 'zlecenia', 'klient', 'podsumowanie', 'dokumentacja', 'szybkie_wyceny'] as const;
export const STATUSY_PYTANIA = ['', 'pilne', 'zalegle', 'otwarte', 'zrobione', 'czeka_na_odpowiedz', 'przyjete', 'odrzucone', 'szkic',
  'zapytanie', 'pomiar', 'wycena', 'zaakceptowana', 'material_zamowiony', 'produkcja', 'gotowe_do_montazu', 'zamontowane'] as const;

export interface Zapytanie {
  temat: string; od: string | null; do: string | null; kto: string | null; klient: string | null; nr: number | null; status: string | null; szczegoly: boolean;
}
export interface Ja { userId: string | null; name: string }

const STREFA = 'Europe/Warsaw';
const MAX = 20;
const DZIEN = /^\d{4}-\d{2}-\d{2}$/;
const dzisISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: STREFA });
const plusDni = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dzienPl = (d: string) => d === dzisISO() ? 'dziś' : d === plusDni(dzisISO(), 1) ? 'jutro'
  : new Date(d + 'T12:00:00Z').toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'numeric' });
const godz = (iso: string) => new Date(iso).toLocaleTimeString('pl-PL', { timeZone: STREFA, hour: '2-digit', minute: '2-digit' });
const kiedy = (iso: string) => `${dzienPl(new Date(iso).toLocaleDateString('sv-SE', { timeZone: STREFA }))} ${godz(iso)}`;
const zl = (n: number | null | undefined) => n == null ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' zł';
const bezPl = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
const mapa = (adres: string) => adres ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(adres)}">${esc(adres)}</a>` : '';
const tel = (t: string | null) => t ? `📞 ${esc(t)}` : '';
const reszta = (n: number) => n > MAX ? `\n<i>…i jeszcze ${n - MAX}. Całość w panelu.</i>` : '';
/** Opis pozycji bez powtórzonej nazwy produktu. */
const opisPoz = (p: { nazwa: string; opis?: string }) => { const o = (p.opis ?? '').includes(',') ? (p.opis ?? '').replace(/^[^,]+, ?/, '') : ''; return o ? ` – ${esc(o)}` : ''; };
const STATUS_OFERTY: Record<string, string> = { szkic: 'szkic', gotowa: 'gotowa (niewysłana)', wyslana: 'wysłana, czeka na odpowiedź', przyjeta: 'przyjęta ✅', odrzucona: 'odrzucona', anulowana: 'anulowana' };

/** Czy nazwisko z pytania pasuje do klienta (bez ogonków, z odmianą: „Kowalskiego” ~ „Kowalski”). */
export function pasujeKlient(pytany: string | null, nazwa: string | null | undefined) {
  if (!pytany) return true;
  if (!nazwa) return false;
  const n = bezPl(nazwa);
  return bezPl(pytany).split(/\s+/).filter(w => w.length > 1).every(w => n.includes(w) || (w.length > 5 && n.includes(w.slice(0, w.length - 3))) || (w.length > 4 && n.includes(w.slice(0, -1))));
}

/** Zakres dni: podany albo domyślny (dziś, a dla „tydzień” AI poda od-do). Najwyżej 31 dni. */
function zakres(z: Zapytanie, domyslnie: 'dzis' | 'brak' | 'miesiac') {
  let od = z.od && DZIEN.test(z.od) ? z.od : null, doo = z.do && DZIEN.test(z.do) ? z.do : null;
  if (!od && !doo) {
    if (domyslnie === 'brak') return null;
    if (domyslnie === 'miesiac') { const d = dzisISO(); return { od: d.slice(0, 8) + '01', do: d }; }
    od = doo = dzisISO();
  }
  od ??= doo; doo ??= od;
  if (doo! < od!) [od, doo] = [doo, od];
  if (Date.parse(doo!) - Date.parse(od!) > 31 * 864e5) doo = plusDni(od!, 31);
  return { od: od!, do: doo! };
}
const opisZakresu = (r: { od: string; do: string }) => r.od === r.do ? dzienPl(r.od) : `${dzienPl(r.od)} – ${dzienPl(r.do)}`;

/** Osoba albo dział z pytania („ja”, „Marek”, „monterzy”). */
async function osoba(orgId: string, kto: string | null, ja: Ja) {
  if (!kto) return null;
  if (/^(ja|mnie|moje|mój|moj|mi)$/i.test(kto.trim())) return ja.userId ? { id: ja.userId, role: null, name: 'Ty' } : null;
  return znajdzOsobe(pool as any, orgId, kto);
}

/** oferta / zlecenie: gdy pokazaliśmy jedną sprawę, bot dodaje pod nią przyciski (PDF, popraw, następny krok). */
type Wynik = { tekst: string; skrot: string; oferta?: string; zlecenie?: string; pliki?: { url: string; pdf: boolean }[] };

export async function odpowiedz(orgId: string, z: Zapytanie, ja: Ja): Promise<Wynik> {
  try {
    const o = await osoba(orgId, z.kto, ja);
    switch (z.temat) {
      case 'plan': return await plan(orgId, z, o);
      case 'pomiary': return await terminy(orgId, z, o, 'pomiar');
      case 'montaze': return await terminy(orgId, z, o, 'montaz');
      case 'zadania': return await zadania(orgId, z, o);
      case 'oferty': return await oferty(orgId, z);
      case 'zlecenia': return await zlecenia(orgId, z);
      case 'klient': return await klient(orgId, z);
      case 'podsumowanie': return await podsumowanie(orgId, z);
      case 'dokumentacja': return await dokumentacja(orgId, z);
      default: return { tekst: 'Nie wiem, o co pytasz. Spróbuj np. „co mamy dziś”, „oferta Kowalskiego”, „na jakim etapie Nowak”.', skrot: 'nie zrozumiałem pytania' };
    }
  } catch (e: any) {
    if (e instanceof UserError) return { tekst: `❓ ${esc(e.message)}`, skrot: 'pytanie o osobę' };
    throw e;
  }
}

// ---------- pomiary i montaże ----------
type Termin = { id: string; nr: number; at: string; klient: string | null; phone: string | null; address: string; title: string; stage: string; kto: string | null; kto_id: string | null };
async function pobierzTerminy(orgId: string, rodzaj: 'pomiar' | 'montaz', r: { od: string; do: string } | null, o: { id: string | null; role: string | null } | null, klientTxt: string | null) {
  const kol = rodzaj === 'pomiar' ? 'pomiar' : 'montaz';
  const rows = await q<Termin>(`select z.id, z.nr, z.${kol}_at as at, c.name as klient, c.phone, coalesce(nullif(z.address, ''), c.address, '') as address, z.title, z.stage,
                                  coalesce(nullif(u.name, ''), u.email) as kto, u.id as kto_id, u.role as kto_role
                                from orders z left join clients c on c.id = z.client_id left join users u on u.id = z.${kol}_user
                                where z.org_id = $1 and z.${kol}_at is not null and z.stage <> 'anulowane'
                                  ${r ? `and (z.${kol}_at at time zone '${STREFA}')::date between $2::date and $3::date` : `and z.${kol}_at > now() - interval '1 day'`}
                                order by z.${kol}_at limit 200`, r ? [orgId, r.od, r.do] : [orgId]);
  return rows.filter((t: any) => (!o || (o.id ? t.kto_id === o.id : t.kto_role === o.role)) && pasujeKlient(klientTxt, t.klient));
}
const wierszTerminu = (t: Termin, zDniem: boolean) => [
  `• <b>${zDniem ? kiedy(t.at) : godz(t.at)}</b> ${esc(t.klient ?? 'bez klienta')} · zlecenie nr ${t.nr}${t.kto ? ` · ${esc(t.kto)}` : ''}`,
  [mapa(t.address), tel(t.phone)].filter(Boolean).join(' · '),
].filter(Boolean).join('\n   ');

async function terminy(orgId: string, z: Zapytanie, o: any, rodzaj: 'pomiar' | 'montaz'): Promise<Wynik> {
  const r = zakres(z, z.klient || z.nr ? 'brak' : 'dzis');
  let lista = await pobierzTerminy(orgId, rodzaj, r, o, z.klient);
  if (z.nr) lista = lista.filter(t => t.nr === z.nr);
  const co = rodzaj === 'pomiar' ? 'Pomiary' : 'Montaże';
  const dla = o ? ` (${esc(o.name)})` : '';
  const kiedyTxt = r ? opisZakresu(r) : 'najbliższe';
  if (!lista.length) return { tekst: `${rodzaj === 'pomiar' ? '📏' : '🔧'} ${co}${dla}, ${kiedyTxt}: brak.`, skrot: `${co.toLowerCase()} ${kiedyTxt}: brak` };
  const zDniem = !r || r.od !== r.do;
  return {
    tekst: [`${rodzaj === 'pomiar' ? '📏' : '🔧'} <b>${co}${dla}, ${kiedyTxt}: ${lista.length}</b>`, ...lista.slice(0, MAX).map(t => wierszTerminu(t, zDniem))].join('\n') + reszta(lista.length),
    skrot: `${co.toLowerCase()} ${kiedyTxt}: ${lista.slice(0, 8).map(t => `zlecenie nr ${t.nr} ${t.klient ?? ''}`).join('; ')}`,
  };
}

// ---------- zadania ----------
type Zad = { id: string; title: string; day: string; starts_at: string | null; pilne: boolean; done_at: string | null; assignee_id: string | null; assignee_role: string | null; kto: string | null; zl_nr: number | null; zl_klient: string | null; of_nr: number | null; of_klient: string | null; note: string };
async function pobierzZadania(orgId: string, r: { od: string; do: string } | null, z: Zapytanie, o: any) {
  const zrobione = z.status === 'zrobione';
  const rows = await q<Zad>(`select t.id, t.title, to_char(t.day, 'YYYY-MM-DD') as day, t.starts_at, t.pilne, t.done_at, t.assignee_id, t.assignee_role, t.note,
                               coalesce(nullif(u.name, ''), u.email) as kto, zo.nr as zl_nr, zc.name as zl_klient, fo.nr as of_nr, fo.klient->>'imie_nazwisko' as of_klient
                             from tasks t left join users u on u.id = t.assignee_id left join orders zo on zo.id = t.order_id left join clients zc on zc.id = zo.client_id
                               left join offers fo on fo.id = t.offer_id
                             where t.org_id = $1 and t.dismissed_at is null and ${zrobione ? `t.done_at > now() - interval '14 days'` : 't.done_at is null'}
                             order by t.day, t.pilne desc, t.starts_at nulls last, t.created_at limit 500`, [orgId]);
  const dzis = dzisISO();
  return rows.filter(t =>
    (z.status === 'zalegle' ? t.day < dzis : !r || zrobione || (t.day >= r.od && t.day <= r.do) || (r.od <= dzis && t.day < dzis))   // zaległe doklejamy do „dziś”
    && (z.status !== 'pilne' || t.pilne)
    && (!o || (o.id ? t.assignee_id === o.id || (!!o.userRole && t.assignee_role === o.userRole) : t.assignee_role === o.role))
    && (!z.klient || pasujeKlient(z.klient, t.zl_klient) || pasujeKlient(z.klient, t.of_klient) || pasujeKlient(z.klient, t.title))
    && (!z.nr || t.zl_nr === z.nr || t.of_nr === z.nr));
}
const wierszZadania = (t: Zad, zDniem: boolean) => {
  const dzis = dzisISO();
  const dla = t.assignee_role ? DZIAL_PL[t.assignee_role] : t.kto;
  const dot = t.zl_nr != null ? `zlecenie nr ${t.zl_nr}${t.zl_klient ? ' ' + t.zl_klient : ''}` : t.of_nr != null ? `oferta nr ${t.of_nr}${t.of_klient ? ' ' + t.of_klient : ''}` : '';
  return `• ${t.pilne && !t.done_at ? '🔴 <b>PILNE</b> ' : ''}${t.done_at ? '✓ ' : ''}${zDniem || t.day < dzis ? `<i>${t.day < dzis && !t.done_at ? 'zaległe, ' : ''}${esc(dzienPl(t.day))}</i> · ` : ''}${t.starts_at ? godz(t.starts_at) + ' ' : ''}${esc(t.title)}`
    + [dla && ` · dla: ${esc(dla)}`, dot && ` · ${esc(dot)}`].filter(Boolean).join('');
};

async function zadania(orgId: string, z: Zapytanie, o: any): Promise<Wynik> {
  if (o?.id) o.userRole = (await q<{ role: string }>(`select role from users where id = $1`, [o.id]))[0]?.role;
  const r = z.status === 'zalegle' || z.status === 'pilne' && !z.od ? null : zakres(z, z.klient || z.nr ? 'brak' : 'dzis');
  const lista = await pobierzZadania(orgId, r, z, o);
  const tytul = [z.status === 'pilne' ? 'Pilne zadania' : z.status === 'zalegle' ? 'Zaległe zadania' : z.status === 'zrobione' ? 'Zrobione zadania (14 dni)' : 'Zadania',
    o && `dla: ${o.name}`, z.klient && `klient: ${z.klient}`, r && opisZakresu(r)].filter(Boolean).join(', ');
  if (!lista.length) return { tekst: `📝 ${esc(tytul)}: brak.`, skrot: `${tytul}: brak` };
  const zDniem = !r || r.od !== r.do;
  return {
    tekst: [`📝 <b>${esc(tytul)}: ${lista.length}</b>`, ...lista.slice(0, MAX).map(t => wierszZadania(t, zDniem))].join('\n') + reszta(lista.length),
    skrot: `${tytul}: ${lista.slice(0, 8).map(t => t.title).join('; ')}`,
  };
}

// ---------- plan dnia ----------
async function plan(orgId: string, z: Zapytanie, o: any): Promise<Wynik> {
  const r = zakres(z, 'dzis')!;
  if (o?.id) o.userRole = (await q<{ role: string }>(`select role from users where id = $1`, [o.id]))[0]?.role;
  const [pom, mon, zad] = [await pobierzTerminy(orgId, 'pomiar', r, o, z.klient), await pobierzTerminy(orgId, 'montaz', r, o, z.klient), await pobierzZadania(orgId, r, { ...z, status: '' }, o)];
  const prod = o || z.klient ? [] : await q<{ nr: number; klient: string | null; stage: string }>(
    `select z.nr, c.name as klient, z.stage from orders z left join clients c on c.id = z.client_id
      where z.org_id = $1 and z.stage in ('zaakceptowana','material_zamowiony','produkcja','gotowe_do_montazu') order by z.stage_changed_at`, [orgId]);
  const dni: string[] = []; for (let d = r.od; d <= r.do && dni.length < 14; d = plusDni(d, 1)) dni.push(d);
  const czesci: string[] = [`🗓 <b>Plan${o ? ` (${esc(o.name)})` : ''}: ${esc(opisZakresu(r))}</b>`];
  const dzis = dzisISO();
  for (const d of dni) {
    const dz = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: STREFA }) === d;
    const p = pom.filter(t => dz(t.at)), m = mon.filter(t => dz(t.at)), t = zad.filter(x => x.day === d || (d === dzis && x.day < dzis));
    const blok = [
      p.length && `📏 Pomiary:\n${p.map(x => wierszTerminu(x, false)).join('\n')}`,
      m.length && `🔧 Montaże:\n${m.map(x => wierszTerminu(x, false)).join('\n')}`,
      t.length && `📝 Zadania:\n${t.slice(0, MAX).map(x => wierszZadania(x, false)).join('\n')}${reszta(t.length)}`,
    ].filter(Boolean);
    if (dni.length > 1) czesci.push(`\n<b>${esc(dzienPl(d))}</b>${blok.length ? '' : ': nic'}`);
    czesci.push(...(blok as string[]));
  }
  if (dni.length === 1 && czesci.length === 1) czesci.push('Nic nie zaplanowane.');
  if (prod.length) {
    const ile = (s: string) => prod.filter(x => x.stage === s).length;
    czesci.push(`\n🏭 W toku: ${[['zaakceptowana', 'czeka na materiał'], ['material_zamowiony', 'materiał zamówiony'], ['produkcja', 'w produkcji'], ['gotowe_do_montazu', 'gotowe do montażu']].filter(([s]) => ile(s)).map(([s, l]) => `${l} ${ile(s)}`).join(', ')}`);
  }
  return { tekst: czesci.join('\n'), skrot: `plan ${opisZakresu(r)}: ${pom.length} pomiarów, ${mon.length} montaży, ${zad.length} zadań` };
}

// ---------- oferty ----------
type OfRow = { id: string; nr: number | null; status: string; approved_at: string | null; status_at: string; created_at: string; klient: any; pozycje: any[]; wyliczenie: any; montaz: boolean | null; rabat_pct: number; rabat_zl: number; uwagi: string; zl_nr: number | null };
async function oferty(orgId: string, z: Zapytanie): Promise<Wynik> {
  const statusy: Record<string, string[]> = { czeka_na_odpowiedz: ['gotowa', 'wyslana'], przyjete: ['przyjeta'], odrzucone: ['odrzucona'], szkic: ['szkic'] };
  const rows = await q<OfRow>(`select f.id, f.nr, f.status, f.approved_at, f.status_at, f.created_at, f.klient, f.pozycje, f.wyliczenie, f.montaz, f.rabat_pct, f.rabat_zl, f.uwagi, zo.nr as zl_nr
                                from offers f left join orders zo on zo.id = f.order_id
                                where f.org_id = $1 and f.status <> 'anulowana' order by coalesce(f.approved_at, f.created_at) desc limit 300`, [orgId]);
  const r = zakres(z, 'brak');
  let lista = rows.filter(f => (!statusy[z.status ?? ''] || statusy[z.status!].includes(f.status))
    && (z.status === 'szkic' || f.status !== 'szkic' || !!z.klient)
    && pasujeKlient(z.klient, f.klient?.imie_nazwisko)
    && (!r || (() => { const d = new Date(f.approved_at ?? f.created_at).toLocaleDateString('sv-SE', { timeZone: STREFA }); return d >= r.od && d <= r.do; })()));
  if (z.nr) lista = lista.filter(f => f.nr === z.nr || f.zl_nr === z.nr);
  if (!lista.length) return { tekst: `💼 Nie znalazłem takiej oferty${z.klient ? ` dla „${esc(z.klient)}”` : ''}${z.nr ? ` (nr ${z.nr})` : ''}.`, skrot: 'oferty: brak' };
  if (lista.length === 1 || z.szczegoly) return szczegolyOferty(lista[0], lista.length);
  const suma = lista.reduce((s, f) => s + (Number(f.wyliczenie?.brutto) || 0), 0);
  return {
    tekst: [`💼 <b>Oferty${{ czeka_na_odpowiedz: ' czekające na odpowiedź', przyjete: ' przyjęte', odrzucone: ' odrzucone', szkic: ' (szkice)' }[z.status ?? ''] ?? ''}: ${lista.length}</b>, razem ${zl(suma)} brutto`,
      ...lista.slice(0, MAX).map(f => `• nr ${numerOferty(f as any)} · ${esc(f.klient?.imie_nazwisko ?? 'bez klienta')} · ${zl(f.wyliczenie?.brutto)} · ${STATUS_OFERTY[f.status] ?? f.status}${f.status === 'wyslana' ? ` od ${esc(dzienPl(new Date(f.status_at).toLocaleDateString('sv-SE', { timeZone: STREFA })))}` : ''}`)].join('\n') + reszta(lista.length),
    skrot: `oferty: ${lista.slice(0, 8).map(f => `nr ${f.nr ?? 'szkic'} ${f.klient?.imie_nazwisko ?? ''}`).join('; ')}`,
  };
}
function szczegolyOferty(f: OfRow, ile: number): Wynik {
  const w = f.wyliczenie ?? {};
  const poz = (w.pozycje ?? []) as { nazwa: string; opis: string; ilosc: number; razem: number | null }[];
  const k = f.klient ?? {};
  return {
    tekst: [
      `💼 <b>Oferta nr ${numerOferty(f as any)}</b> · ${STATUS_OFERTY[f.status] ?? f.status}${f.zl_nr ? ` · zlecenie nr ${f.zl_nr}` : ''}`,
      [k.imie_nazwisko && `👤 ${esc(k.imie_nazwisko)}`, tel(k.telefon), k.adres && mapa(k.adres)].filter(Boolean).join(' · '),
      ...poz.map(p => `• ${p.ilosc}× ${esc(p.nazwa)}${opisPoz(p)}: ${zl(p.razem)}`),
      opisM2(w) && `• ${opisM2(w)!.replace('Łączna', 'łączna')}`,
      w.montaz?.razem ? `• montaż: ${zl(w.montaz.razem)}` : null,
      montazWCenie(w) && `• ${montazWCenie(w)!.toLowerCase()}`,
      opisRabatu(f) && `${opisRabatu(f)}: −${zl(w.rabat)}`,
      `<b>Netto ${zl(w.netto)} · brutto ${zl(w.brutto)}</b>`,
      f.approved_at ? `Zatwierdzona ${esc(dzienPl(new Date(f.approved_at).toLocaleDateString('sv-SE', { timeZone: STREFA })))}` : null,
      f.uwagi ? `Uwagi: ${esc(f.uwagi)}` : null,
      ile > 1 ? `<i>(pasuje jeszcze ${ile - 1}; podaj numer, żeby zobaczyć inną)</i>` : null,
    ].filter(Boolean).join('\n'),
    skrot: `szczegóły oferty nr ${f.nr ?? 'szkic'} ${k.imie_nazwisko ?? ''}`, oferta: f.id,
  };
}

// ---------- zlecenia ----------
type ZlRow = { id: string; nr: number; title: string; address: string; stage: string; stage_changed_at: string; pomiar_at: string | null; montaz_at: string | null; klient: string | null; phone: string | null; pomiar_kto: string | null; montaz_kto: string | null; note: string };
async function zlecenia(orgId: string, z: Zapytanie): Promise<Wynik> {
  const rows = await q<ZlRow>(`select z.id, z.nr, z.title, coalesce(nullif(z.address, ''), c.address, '') as address, z.stage, z.stage_changed_at, z.pomiar_at, z.montaz_at, z.note,
                                 c.name as klient, c.phone, coalesce(nullif(up.name, ''), up.email) as pomiar_kto, coalesce(nullif(um.name, ''), um.email) as montaz_kto
                               from orders z left join clients c on c.id = z.client_id left join users up on up.id = z.pomiar_user left join users um on um.id = z.montaz_user
                               where z.org_id = $1 order by z.updated_at desc limit 500`, [orgId]);
  const etap = z.status && (ETAP_PL as any)[z.status] ? z.status : null;
  let lista = rows.filter(r => (etap ? r.stage === etap : (z.klient || z.nr ? true : !['zamontowane', 'anulowane'].includes(r.stage))) && pasujeKlient(z.klient, r.klient));
  if (z.nr) lista = lista.filter(r => r.nr === z.nr);
  if (!lista.length) return { tekst: `📋 Nie znalazłem takiego zlecenia${z.klient ? ` dla „${esc(z.klient)}”` : ''}${etap ? ` na etapie „${ETAP_PL[etap as keyof typeof ETAP_PL]}”` : ''}.`, skrot: 'zlecenia: brak' };
  if (lista.length === 1 || z.szczegoly) return szczegolyZlecenia(orgId, lista[0], lista.length);
  return {
    tekst: [`📋 <b>Zlecenia${etap ? ` (${ETAP_PL[etap as keyof typeof ETAP_PL]})` : ' w toku'}: ${lista.length}</b>`,
      ...lista.slice(0, MAX).map(r => `• nr ${r.nr} · ${esc(r.klient ?? 'bez klienta')} · ${esc(ETAP_PL[r.stage as keyof typeof ETAP_PL] ?? r.stage)}${r.montaz_at ? ` · montaż ${esc(kiedy(r.montaz_at))}` : r.pomiar_at && new Date(r.pomiar_at) > new Date() ? ` · pomiar ${esc(kiedy(r.pomiar_at))}` : ''}`)].join('\n') + reszta(lista.length),
    skrot: `zlecenia: ${lista.slice(0, 8).map(r => `nr ${r.nr} ${r.klient ?? ''}`).join('; ')}`,
  };
}
async function szczegolyZlecenia(orgId: string, r: ZlRow, ile: number): Promise<Wynik> {
  const of = await q<{ nr: number | null; status: string; approved_at: string | null; brutto: number | null; pozycje: any[] | null }>(
    `select nr, status, approved_at, (wyliczenie->>'brutto')::float as brutto, wyliczenie->'pozycje' as pozycje from offers where order_id = $1 and status <> 'anulowana' order by status = 'przyjeta' desc, created_at desc`, [r.id]);
  const zad = await q<{ title: string; day: string; pilne: boolean }>(`select title, to_char(day, 'YYYY-MM-DD') as day, pilne from tasks where org_id = $1 and order_id = $2 and done_at is null and dismissed_at is null order by day`, [orgId, r.id]);
  const [dok] = await q<{ n: number }>(`select (select count(*) from order_docs where order_id = $2 and org_id = $1)::int + (select count(*) from files where org_id = $1 and linked_type = 'zlecenie' and linked_id = $2)::int as n`, [orgId, r.id]);
  const glowna = of.find(o => o.status === 'przyjeta') ?? of[0];
  return {
    tekst: [
      `📋 <b>Zlecenie nr ${r.nr}</b> · ${esc(r.klient ?? 'bez klienta')} · etap: <b>${esc(ETAP_PL[r.stage as keyof typeof ETAP_PL] ?? r.stage)}</b> (od ${esc(dzienPl(new Date(r.stage_changed_at).toLocaleDateString('sv-SE', { timeZone: STREFA })))})`,
      [mapa(r.address), tel(r.phone)].filter(Boolean).join(' · '),
      r.pomiar_at && `📏 Pomiar: ${esc(kiedy(r.pomiar_at))}${r.pomiar_kto ? ` (${esc(r.pomiar_kto)})` : ''}`,
      r.montaz_at ? `🔧 Montaż: ${esc(kiedy(r.montaz_at))}${r.montaz_kto ? ` (${esc(r.montaz_kto)})` : ''}` : !['zamontowane', 'anulowane'].includes(r.stage) && ['zaakceptowana', 'material_zamowiony', 'produkcja', 'gotowe_do_montazu'].includes(r.stage) ? '🔧 Montaż: jeszcze nieumówiony' : null,
      glowna?.pozycje?.length ? `Do zrobienia:\n${glowna.pozycje.map((p: any) => `• ${p.ilosc}× ${esc(p.nazwa)}${opisPoz(p)}`).join('\n')}` : null,
      of.length ? `Oferty: ${of.map(o => `nr ${o.nr ?? 'szkic'} (${STATUS_OFERTY[o.status] ?? o.status}, ${zl(o.brutto)})`).join(', ')}` : null,
      zad.length ? `Otwarte zadania:\n${zad.map(t => `• ${t.pilne ? '🔴 ' : ''}${esc(dzienPl(t.day))}: ${esc(t.title)}`).join('\n')}` : null,
      r.note ? `Notatka: ${esc(r.note)}` : null,
      dok.n ? `📁 Dokumentacja: ${dok.n} (napisz „pokaż zdjęcia”)` : null,
      ile > 1 ? `<i>(pasuje jeszcze ${ile - 1}; podaj numer zlecenia, żeby zobaczyć inne)</i>` : null,
    ].filter(Boolean).join('\n'),
    skrot: `szczegóły zlecenia nr ${r.nr} ${r.klient ?? ''}`, zlecenie: r.id,
  };
}

// ---------- dokumentacja: opisy tekstem, zdjęcia i PDF-y jako pliki ----------
async function dokumentacja(orgId: string, z: Zapytanie): Promise<Wynik> {
  if (!z.klient && !z.nr) return { tekst: '❓ Czyje zdjęcia pokazać? Podaj nazwisko albo numer zlecenia.', skrot: 'pytanie o dokumentację' };
  const rows = (await q<{ id: string; nr: number; klient: string | null; n: number }>(`select z.id, z.nr, c.name as klient,
      (select count(*) from order_docs w where w.order_id = z.id)::int + (select count(*) from files f where f.org_id = z.org_id and f.linked_type = 'zlecenie' and f.linked_id = z.id)::int as n
    from orders z left join clients c on c.id = z.client_id where z.org_id = $1 order by z.updated_at desc limit 500`, [orgId]))
    .filter(r => (z.nr ? r.nr === z.nr : true) && pasujeKlient(z.klient, r.klient));
  const kto = z.klient ? `„${esc(z.klient)}”` : `zlecenia nr ${z.nr}`;
  if (!rows.length) return { tekst: `📁 Nie znalazłem zlecenia dla ${kto}.`, skrot: 'dokumentacja: brak zlecenia' };
  const zDok = rows.filter(r => r.n);
  if (!zDok.length) return { tekst: `📁 Dla ${kto} nie ma jeszcze zdjęć ani opisów. Wyślij mi zdjęcie z nazwiskiem klienta, a je zapiszę.`, skrot: 'dokumentacja: brak' };
  if (zDok.length > 1 && !z.nr && new Set(zDok.map(r => r.klient)).size > 1) return {
    tekst: ['📁 Pasuje kilka zleceń. Podaj numer:', ...zDok.slice(0, MAX).map(r => `• nr ${r.nr} · ${esc(r.klient ?? 'bez klienta')}`)].join('\n'),
    skrot: `dokumentacja, do wyboru: ${zDok.slice(0, 8).map(r => `zlecenie nr ${r.nr} ${r.klient ?? ''}`).join('; ')}`,
  };
  const r = zDok[0];
  const wpisy = await listaWpisow(orgId, r.id, true);
  const pomiar = await q<{ id: string; mime: string }>(`select id, mime from files where org_id = $1 and linked_type = 'zlecenie' and linked_id = $2 order by created_at desc`, [orgId, r.id]);
  const urls = await signedUrls(orgId, pomiar.map(p => p.id));
  const pliki = [...wpisy.flatMap(w => w.pliki), ...pomiar.map(p => ({ url: urls[p.id] ?? null, pdf: p.mime === 'application/pdf' }))].flatMap(p => p.url ? [{ url: p.url, pdf: p.pdf }] : []);
  const zdjec = pliki.filter(p => !p.pdf).length;
  return {
    tekst: [`📁 <b>Dokumentacja: zlecenie nr ${r.nr}</b>${r.klient ? ` · ${esc(r.klient)}` : ''}`,
      ...wpisy.filter(w => w.opis).slice(0, MAX).map(w => `• <i>${esc(dzienPl(new Date(w.created_at).toLocaleDateString('sv-SE', { timeZone: STREFA })))}</i>: ${esc(w.opis)}`),
      zdjec > 10 ? `Pokazuję 10 najnowszych zdjęć z ${zdjec}. Reszta jest w panelu.` : null,
      zDok.length > 1 ? `<i>(ten klient ma jeszcze zdjęcia w: ${zDok.slice(1, 6).map(x => `nr ${x.nr}`).join(', ')})</i>` : null].filter(Boolean).join('\n'),
    skrot: `dokumentacja zlecenia nr ${r.nr} ${r.klient ?? ''}`, pliki,
  };
}

// ---------- klient ----------
async function klient(orgId: string, z: Zapytanie): Promise<Wynik> {
  if (!z.klient) return { tekst: '❓ O którego klienta chodzi? Podaj nazwisko.', skrot: 'pytanie o klienta' };
  const rows = (await q<{ id: string; name: string; phone: string; email: string; address: string; note: string }>(`select id, name, phone, email, address, note from clients where org_id = $1 order by updated_at desc limit 2000`, [orgId]))
    .filter(c => pasujeKlient(z.klient, c.name));
  if (!rows.length) return { tekst: `👤 Nie mam klienta „${esc(z.klient)}”.`, skrot: 'klient: brak' };
  if (rows.length > 1 && !z.szczegoly) return {
    tekst: [`👤 Pasuje kilku klientów:`, ...rows.slice(0, MAX).map(c => `• ${esc(c.name)}${c.phone ? ` · ${esc(c.phone)}` : ''}${c.address ? ` · ${esc(c.address)}` : ''}`), 'Powiedz, o którego chodzi (np. z adresem).'].join('\n'),
    skrot: `klienci: ${rows.slice(0, 8).map(c => c.name).join('; ')}`,
  };
  const c = rows[0];
  const zl_ = await q<{ nr: number; stage: string; title: string }>(`select nr, stage, title from orders where org_id = $1 and client_id = $2 order by created_at desc limit 10`, [orgId, c.id]);
  const of = await q<{ nr: number | null; status: string; brutto: number | null; approved_at: string | null }>(`select nr, status, (wyliczenie->>'brutto')::float as brutto, approved_at from offers where org_id = $1 and client_id = $2 and status <> 'anulowana' order by created_at desc limit 10`, [orgId, c.id]);
  return {
    tekst: [
      `👤 <b>${esc(c.name)}</b>`, tel(c.phone), c.address && `📍 ${mapa(c.address)}`, c.email && `✉️ ${esc(c.email)}`, c.note && `Notatka: ${esc(c.note)}`,
      zl_.length ? `Zlecenia:\n${zl_.map(x => `• nr ${x.nr} · ${esc(ETAP_PL[x.stage as keyof typeof ETAP_PL] ?? x.stage)}${x.title ? ` · ${esc(x.title.slice(0, 60))}` : ''}`).join('\n')}` : 'Zleceń brak.',
      of.length ? `Oferty:\n${of.map(x => `• nr ${x.nr ?? 'szkic'} · ${STATUS_OFERTY[x.status] ?? x.status} · ${zl(x.brutto)}`).join('\n')}` : null,
    ].filter(Boolean).join('\n'),
    skrot: `klient ${c.name}`,
  };
}

// ---------- podsumowanie ----------
async function podsumowanie(orgId: string, z: Zapytanie): Promise<Wynik> {
  const r = zakres(z, 'miesiac')!;
  const p = [orgId, r.od, r.do];
  const dzien = (kol: string) => `(${kol} at time zone '${STREFA}')::date between $2::date and $3::date`;
  const [[a], [b], [c], [d], [e]] = [
    await q<{ n: number }>(`select count(*)::int n from orders where org_id = $1 and ${dzien('created_at')}`, p),
    await q<{ n: number }>(`select count(*)::int n from orders where org_id = $1 and stage = 'zamontowane' and ${dzien('stage_changed_at')}`, p),
    await q<{ n: number; s: number }>(`select count(*)::int n, coalesce(sum((wyliczenie->>'brutto')::numeric), 0)::float s from offers where org_id = $1 and approved_at is not null and ${dzien('approved_at')}`, p),
    await q<{ n: number; s: number }>(`select count(*)::int n, coalesce(sum((wyliczenie->>'brutto')::numeric), 0)::float s from offers where org_id = $1 and status = 'przyjeta' and ${dzien('status_at')}`, p),
    await q<{ n: number; s: number }>(`select count(*)::int n, coalesce(sum((wyliczenie->>'brutto')::numeric), 0)::float s from offers where org_id = $1 and status in ('gotowa','wyslana')`, [orgId]),
  ];
  const [odrz] = await q<{ n: number }>(`select count(*)::int n from offers where org_id = $1 and status = 'odrzucona' and ${dzien('status_at')}`, p);
  return {
    tekst: [`📊 <b>Podsumowanie: ${esc(opisZakresu(r))}</b>`,
      `• nowe zlecenia: ${a.n}`, `• zamontowane: ${b.n}`,
      `• zatwierdzone oferty: ${c.n} na ${zl(c.s)}`, `• przyjęte oferty: ${d.n} na ${zl(d.s)}`, `• odrzucone oferty: ${odrz.n}`,
      `\nTeraz czeka na odpowiedź klienta: ${e.n} ofert na ${zl(e.s)}`].join('\n'),
    skrot: `podsumowanie ${opisZakresu(r)}`,
  };
}
