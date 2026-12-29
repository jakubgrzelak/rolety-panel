// Szybka wycena: „ile to kosztuje?” bez danych klienta. Osobna tabela, więc nie zakłada klienta ani zlecenia, nie liczy się do ofert i nie robi przypomnień.
// Cenę liczy ten sam kod co ofertę (lib/wycena.ts). Gdy klient się zdecyduje, powstaje z niej zwykły szkic oferty.
import { pool, q, tx } from './db.ts';
import { audit, UserError } from './service.ts';
import { wczytajKatalog } from './cennik.ts';
import { dodatkiDla, nazwaTkaniny, policzOferte, tkaninyDla, znajdzProdukt, znajdzTkanine, zl, type Katalog, type Pozycja, type Wyliczenie } from './wycena.ts';

export const DNI_SZYBKIEJ = 30;
export interface StanSzybkiej { pozycje: Pozycja[]; montaz: boolean | null; firma: boolean | null; rabat_pct: number; rabat_zl: number; vat_reczny: number | null }
export interface OpisPozycji { tytul: string; szczegoly: string }
export interface Szybka { id: string; org_id: string; stan: StanSzybkiej; opis: OpisPozycji[]; brutto: number | null; pytanie: string | null; tg_message_id: string | null; offer_id: string | null; wyceniona_at: string; ruszona_at: string }
export interface WynikSzybkiej {
  stan: StanSzybkiej;                       // z dobranym kolorem, gotowy do oferty
  wyliczenie: Wyliczenie; opis: OpisPozycji[];
  inne: { nazwa: string; brutto: number }[];   // cena w innym kolorze, gdy szef koloru nie podał
  pytanie: string | null;
  napedy: { code: string; etykieta: string }[] | null;   // pytanie o napęd z krótką listą: przyciski
  niepoliczone: string[];                   // powody, dla których cennik nie daje ceny
}

const NAPED_KROTKO: Record<string, string> = { 'naped-klawisz': 'Na klawisz', 'naped-radio': 'Radiowy, na pilota', 'naped-aplikacja': 'Na telefon (aplikacja)' };
const napedyProduktu = (k: Katalog, x: Pozycja) => { const p = znajdzProdukt(k, x.produkt); return p ? dodatkiDla(k, p).filter(d => d.wybor === 'naped') : []; };
const maNaped = (k: Katalog, x: Pozycja) => napedyProduktu(k, x).some(d => x.dodatki.some(c => c.toLowerCase() === d.code.toLowerCase()));
const bezCeny = (x: Pozycja) => x.cena_brutto == null && x.cena_reczna == null;

/** Kolory do wyboru, gdy szef koloru nie podał, a jest ich najwyżej trzy (rolety zewnętrzne: standardowy i drewnopodobny). Najtańszy pierwszy. */
function koloryDoWyboru(k: Katalog, x: Pozycja) {
  const p = znajdzProdukt(k, x.produkt);
  if (!p || x.tkanina || !p.grupy.some(g => g)) return [];
  const cena = (grupa: string) => Math.min(...k.komorki.filter(c => c.product_id === p.id && c.grupa === grupa && c.cena != null).map(c => c.cena!));
  const kolory = tkaninyDla(k, p);
  return kolory.length > 3 ? [] : [...kolory].sort((a, b) => cena(a.grupa) - cena(b.grupa));
}

export function policzSzybka(k: Katalog, s: StanSzybkiej, vat_pct: number): WynikSzybkiej {
  const wybory = s.pozycje.map(x => koloryDoWyboru(k, x));
  // montażu nie dopytujemy: pytający chce wiedzieć, ile zapłaci razem
  const wKolorze = (nr: number): StanSzybkiej => ({ ...s, montaz: s.montaz ?? true, pozycje: s.pozycje.map((x, i) => wybory[i].length ? { ...x, tkanina: wybory[i][Math.min(nr, wybory[i].length - 1)].code } : x) });
  const licz = (st: StanSzybkiej) => policzOferte(k, { ...st, vat_pct, klient: { firma: st.firma }, bez_klienta: true });
  const stan = wKolorze(0), w = licz(stan);
  const inne: WynikSzybkiej['inne'] = [];
  const pytanie = w.braki[0]?.replace(/^Pozycja 1: /, s.pozycje.length === 1 ? '' : 'Pozycja 1: ') ?? null;
  if (!pytanie) for (let nr = 1; nr < Math.max(0, ...wybory.map(x => x.length)); nr++)
    inne.push({ nazwa: [...new Set(wybory.flatMap(x => x[nr]?.name.toLowerCase() ?? []))].join(' / '), brutto: licz(wKolorze(nr)).brutto });
  // napęd: jedno pytanie dla wszystkich okien, które go nie mają, o ile dotyczy tych samych napędów
  let napedy: WynikSzybkiej['napedy'] = null;
  if (/jaki napęd/.test(w.braki[0] ?? '')) {
    const bez = stan.pozycje.filter(x => bezCeny(x) && napedyProduktu(k, x).length && !maNaped(k, x)).map(x => napedyProduktu(k, x));
    const kody = (l: { code: string }[]) => l.map(d => d.code).join();
    if (bez.length && bez[0].length <= 4 && bez.every(l => kody(l) === kody(bez[0]))) napedy = bez[0].map(d => ({ code: d.code, etykieta: NAPED_KROTKO[d.code] ?? d.name.replace(/^Napęd /, '') }));
  }
  return {
    stan, wyliczenie: w, opis: stan.pozycje.map((x, i) => opisPozycji(k, x, w.pozycje[i].nazwa, w.pozycje[i].ilosc)), inne, napedy,
    pytanie: napedy ? 'Jaki napęd?' : pytanie && pytanie[0].toUpperCase() + pytanie.slice(1),
    niepoliczone: pytanie ? [] : w.pozycje.filter(p => p.razem == null).map(p => `${p.nazwa}: ${p.uwagi.join(' ') || 'brak ceny w cenniku.'}`),
  };
}

function opisPozycji(k: Katalog, x: Pozycja, nazwa: string, ilosc: number): OpisPozycji {
  const p = znajdzProdukt(k, x.produkt), t = p && znajdzTkanine(k, p, x.tkanina);
  const wymiar = x.szer_cm != null && x.wys_cm != null ? ` ${x.szer_cm}×${x.wys_cm} cm` : x.razem_m2 ? `, razem ${String(x.razem_m2).replace('.', ',')} m²` : '';
  const dodatki = p ? dodatkiDla(k, p).filter(d => x.dodatki.some(c => c.toLowerCase() === d.code.toLowerCase())) : [];
  const napedy = dodatki.filter(d => d.wybor === 'naped');
  const szczegoly = [...napedy, ...dodatki.filter(d => d.wybor !== 'naped')].map(d => ({ 'naped-klawisz': 'napęd na klawisz', 'naped-radio': 'napęd radiowy', 'naped-aplikacja': 'napęd pod aplikację' }[d.code] ?? d.name.replace(/^Napęd /, 'napęd ')));
  if (p && t) szczegoly.push(`${nazwaTkaniny(p)} ${t.name[0].toLowerCase()}${t.name.slice(1)}`);
  const txt = szczegoly.join(', ');
  return { tytul: `${ilosc}× ${nazwa}${wymiar}`, szczegoly: txt && txt[0].toUpperCase() + txt.slice(1) };
}

// ---------- baza ----------
const SW = (r: any): Szybka => ({ ...r, brutto: r.brutto == null ? null : Number(r.brutto) });
const AKTUALNA = `offer_id is null and wyceniona_at > now() - interval '${DNI_SZYBKIEJ} days'`;

export async function pobierzSzybka(orgId: string, id: string) {
  const [r] = await q(`select * from szybkie_wyceny where id = $1 and org_id = $2`, [id, orgId]);
  return r ? SW(r) : null;
}
/** Szybka wycena, o której właśnie rozmawiamy: do niej odnosi się „a radiowe?”. */
export async function ostatniaSzybka(orgId: string, chatId: number) {
  const [r] = await q(`select * from szybkie_wyceny where org_id = $1 and chat_id = $2 and ${AKTUALNA} and ruszona_at > now() - interval '2 hours' order by ruszona_at desc limit 1`, [orgId, chatId]);
  return r ? SW(r) : null;
}
/** Wycenione i jeszcze niezamienione w ofertę, najnowsze pierwsze. */
export async function listSzybkie(orgId: string) {
  return (await q(`select id, opis, brutto, stan, wyceniona_at, wyceniona_at + interval '${DNI_SZYBKIEJ} days' as zniknie_at from szybkie_wyceny
                   where org_id = $1 and brutto is not null and ${AKTUALNA} order by wyceniona_at desc limit 200`, [orgId])).map(r => ({ ...SW(r), zniknie_at: r.zniknie_at as string }));
}
export const usunStareSzybkie = () => q(`delete from szybkie_wyceny where wyceniona_at < now() - interval '${DNI_SZYBKIEJ} days'`);

/** Liczy z aktualnym cennikiem i zapisuje. id = null zakłada nową. */
export async function zapiszSzybka(orgId: string, chatId: number, userId: string, id: string | null, stan: StanSzybkiej) {
  const k = await wczytajKatalog(orgId, undefined, stan.pozycje.flatMap(p => p.produkt ?? []));
  const [s] = await q<{ vat_pct: string }>('select vat_pct from settings where org_id = $1', [orgId]);
  const r = policzSzybka(k, stan, Number(s?.vat_pct ?? 8));
  const brutto = r.pytanie || r.niepoliczone.length ? null : r.wyliczenie.brutto;
  // zapisujemy to, co podał szef (bez dobranego koloru): przy następnej zmianie kolor nadal jest otwarty
  const p = [orgId, chatId, userId, JSON.stringify(stan), JSON.stringify(r.opis), brutto, r.pytanie];
  const [w] = id
    ? await q<{ id: string }>(`update szybkie_wyceny set stan = $4, opis = $5, brutto = $6, pytanie = $7, chat_id = $2, user_id = $3, wyceniona_at = now(), ruszona_at = now() where org_id = $1 and id = $8 and offer_id is null returning id`, [...p, id])
    : await q<{ id: string }>(`insert into szybkie_wyceny (org_id, chat_id, user_id, stan, opis, brutto, pytanie) values ($1,$2,$3,$4,$5,$6,$7) returning id`, p);
  if (!w) throw new UserError('Z tej wyceny powstała już oferta.');
  return { ...r, id: w.id, brutto };
}

/** Te same okna: liczy się rozmiar i ilość, kolejność nie. Pola, których szef nie podał, nie przeszkadzają. */
export function pasujaOkna(szukane: Pick<Pozycja, 'szer_cm' | 'wys_cm' | 'ilosc' | 'produkt'>[], pozycje: Pozycja[]) {
  const wolne = [...pozycje];
  return szukane.every(x => {
    const i = wolne.findIndex(p => (x.szer_cm == null || x.szer_cm === p.szer_cm) && (x.wys_cm == null || x.wys_cm === p.wys_cm) && (!x.ilosc || x.ilosc === (p.ilosc ?? 1)) && (!x.produkt || x.produkt === p.produkt));
    if (i >= 0) wolne.splice(i, 1);
    return i >= 0;
  });
}

/** Szkic oferty z szybkiej wyceny (bot i panel). Dwa kliknięcia dają jedną ofertę. Klienta dopisuje szef w następnym kroku. */
export async function ofertaZSzybkiej(orgId: string, actor: string, userId: string | null, id: string) {
  const k = await wczytajKatalog(orgId);
  const { pobierzOferte, przelicz } = await import('./rolety.ts');
  return tx(async c => {
    const { rows: [r] } = await c.query(`select * from szybkie_wyceny where id = $1 and org_id = $2 for update`, [id, orgId]);
    if (!r) throw new UserError(`Tej wyceny już nie ma (trzymam je ${DNI_SZYBKIEJ} dni).`);
    if (r.offer_id) return { id: r.offer_id as string, nowa: false, byla: null, jest: null };
    if (r.brutto == null) throw new UserError('Ta wycena nie ma jeszcze ceny.');
    const { rows: [s] } = await c.query('select vat_pct from settings where org_id = $1', [orgId]);
    const vat = Number(s?.vat_pct ?? 8), st = policzSzybka(k, r.stan, vat).stan;
    const start = [{ kto: 'bot', rodzaj: 'szybka', tekst: 'Oferta z szybkiej wyceny. Trzeba podać klienta.', at: new Date().toISOString() }];
    const { rows: [o] } = await c.query(`insert into offers (org_id, user_id, klient, pozycje, montaz, rabat_pct, rabat_zl, vat_pct, vat_reczny, rozmowa, created_by)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [orgId, userId, JSON.stringify(st.firma == null ? {} : { firma: st.firma }), JSON.stringify(st.pozycje), st.montaz, st.rabat_pct, st.rabat_zl, vat, st.vat_reczny, JSON.stringify(start), actor]);
    const w = await przelicz(c, orgId, (await pobierzOferte(orgId, o.id, c))!);
    await c.query('update szybkie_wyceny set offer_id = $2 where id = $1', [id, o.id]);
    await audit(c, orgId, actor, 'Oferta z szybkiej wyceny (szkic)', { id: o.id });
    return { id: o.id as string, nowa: true, byla: zl(Number(r.brutto)), jest: w.brutto };
  });
}
