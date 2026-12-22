// Bot: „oferta Kowalskiego”, „montaż u Mazura” → konkretna oferta albo zlecenie. AI podaje numer z list albo samo nazwisko, resztę sprawdza baza.
import { q } from './db.ts';
import { UserError } from './service.ts';
import { pasujeKlient } from './odpowiedzi.ts';
import { numerOferty } from './oferta-pdf.ts';
import { ETAP_PL } from './rolety.ts';
import { kwota } from './wycena.ts';
import { esc } from './telegram.ts';

const STATUS_PL: Record<string, string> = { szkic: 'szkic', gotowa: 'niewysłana', wyslana: 'wysłana', przyjeta: 'przyjęta', odrzucona: 'odrzucona' };
export interface OfertaDop { id: string; nr: number | null; status: string; approved_at: string | null; klient: string; brutto: number | null; order_id: string | null; zl_nr: number | null }
export interface ZlecenieDop { id: string; nr: number; stage: string; title: string; address: string; klient: string; client_id: string | null; pomiar_at: string | null; montaz_at: string | null }
/** Jedna sprawa albo pytanie do szefa, gdy pasuje kilka. Brak = UserError ze zrozumiałym tekstem. */
export type Dopasowanie<T> = { jest: T; pytanie?: undefined } | { jest?: undefined; pytanie: string };

const najwyzej = <T>(lista: T[], opis: (x: T) => string) => lista.slice(0, 6).map(opis).join('; ') + (lista.length > 6 ? '; …' : '');

/** woli: statusy, które mają pierwszeństwo (np. „bierze” dotyczy oferty czekającej na odpowiedź, nie odrzuconej rok temu). */
export async function dopasujOferte(orgId: string, d: { nr?: number | null; klient?: string | null }, statusy: string[], woli: string[] = []): Promise<Dopasowanie<OfertaDop>> {
  if (!d.nr && !d.klient) return { pytanie: 'Której oferty to dotyczy? Podaj klienta albo numer.' };
  const wszystkie = await q<OfertaDop>(`select f.id, f.nr, f.status, f.approved_at, coalesce(c.name, f.klient->>'imie_nazwisko', '') as klient, (f.wyliczenie->>'brutto')::float as brutto, f.order_id, z.nr as zl_nr
      from offers f left join clients c on c.id = f.client_id left join orders z on z.id = f.order_id
      where f.org_id = $1 and f.status <> 'anulowana' order by coalesce(f.approved_at, f.updated_at) desc limit 1000`, [orgId]);
  if (d.nr) {
    const o = wszystkie.find(x => x.nr === d.nr);
    if (!o) throw new UserError(`Nie ma oferty nr ${d.nr}.`);
    if (!statusy.includes(o.status)) throw new UserError(`Oferta nr ${numerOferty(o)} jest już ${STATUS_PL[o.status] ?? o.status}.`);
    return { jest: o };
  }
  const klienta = wszystkie.filter(x => pasujeKlient(d.klient!, x.klient));
  let lista = klienta.filter(x => statusy.includes(x.status));
  if (!lista.length) throw new UserError(klienta.length ? `Oferta dla „${klienta[0].klient}” jest już ${STATUS_PL[klienta[0].status] ?? klienta[0].status}.` : `Nie mam oferty dla „${d.klient}”.`);
  const lepsze = lista.filter(x => woli.includes(x.status));
  if (lepsze.length) lista = lepsze;
  if (lista.length === 1) return { jest: lista[0] };
  return { pytanie: `Pasuje kilka ofert: ${najwyzej(lista, x => `${x.nr ? `nr ${x.nr}` : 'szkic'} ${x.klient} (${kwota(x.brutto)}, ${STATUS_PL[x.status]})`)}. O którą chodzi?` };
}

export async function dopasujZlecenie(orgId: string, d: { nr?: number | null; klient?: string | null }, woli: (z: ZlecenieDop) => boolean = () => false): Promise<Dopasowanie<ZlecenieDop>> {
  if (!d.nr && !d.klient) return { pytanie: 'Którego zlecenia to dotyczy? Podaj klienta albo numer.' };
  const wszystkie = await q<ZlecenieDop>(`select z.id, z.nr, z.stage, z.title, z.address, coalesce(c.name, '') as klient, z.client_id, z.pomiar_at, z.montaz_at
      from orders z left join clients c on c.id = z.client_id where z.org_id = $1 order by z.updated_at desc limit 1000`, [orgId]);
  if (d.nr) {
    const z = wszystkie.find(x => x.nr === d.nr);
    if (!z) throw new UserError(`Nie ma zlecenia nr ${d.nr}.`);
    return { jest: z };
  }
  let lista = wszystkie.filter(x => pasujeKlient(d.klient!, x.klient));
  if (!lista.length) throw new UserError(`Nie mam zlecenia dla „${d.klient}”.`);
  const wToku = lista.filter(x => !['zamontowane', 'anulowane'].includes(x.stage));
  if (wToku.length) lista = wToku;
  const lepsze = lista.filter(woli);
  if (lepsze.length) lista = lepsze;
  if (lista.length === 1) return { jest: lista[0] };
  return { pytanie: `Pasuje kilka zleceń: ${najwyzej(lista, x => `nr ${x.nr} ${x.klient}${x.title ? `, ${x.title.slice(0, 40)}` : ''} (${ETAP_PL[x.stage as keyof typeof ETAP_PL] ?? x.stage})`)}. O które chodzi?` };
}

export interface KlientDop { id: string; name: string; phone: string; email: string; address: string; firma: boolean }
export async function dopasujKlienta(orgId: string, kogo: string | null): Promise<Dopasowanie<KlientDop>> {
  if (!kogo) return { pytanie: 'O którego klienta chodzi?' };
  const lista = (await q<KlientDop>('select id, name, phone, email, address, firma from clients where org_id = $1 order by updated_at desc limit 5000', [orgId])).filter(c => pasujeKlient(kogo, c.name));
  if (!lista.length) throw new UserError(`Nie mam klienta „${kogo}”.`);
  const dokladnie = lista.filter(c => c.name.toLowerCase() === kogo.toLowerCase());
  if (dokladnie.length === 1) return { jest: dokladnie[0] };
  if (lista.length === 1) return { jest: lista[0] };
  return { pytanie: `Pasuje kilku klientów: ${najwyzej(lista, c => [c.name, c.phone, c.address].filter(Boolean).join(', '))}. O którego chodzi?` };
}

/** Podgląd zmiany: „telefon: 600 100 200 → 700 200 300”. */
export interface Zmiana { co: string; przed: string; po: string }
export const linieZmian = (z: Zmiana[]) => z.map(x => `${esc(x.co)}: ${esc(x.przed || '(puste)')} → <b>${esc(x.po || '(puste)')}</b>`);
