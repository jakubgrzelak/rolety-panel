// Cenniki w bazie: wczytanie katalogu do liczenia (lib/wycena.ts), krótki opis dla AI, edycja w panelu, przykładowy cennik.
import { pool, q, tx, type Tx } from './db.ts';
import { audit, UserError } from './service.ts';
import { zl, type Katalog, type Produkt } from './wycena.ts';

type Db = Tx | typeof pool;
const num = (v: unknown) => (v == null ? null : Number(v));
/** dokladnie = bez zaokrąglania: cenniki klient_brutto wracają potem do ceny brutto i nie mogą zgubić grosza. */
const netto = (v: number | null, vat: unknown, dokladnie = false) => {
  if (v == null || !Number(vat)) return v;
  const n = v / (1 + Number(vat) / 100);
  return dokladnie ? n : zl(n);
};

/** Katalog aktywnych cenników firmy + usługi firmy (montaż). Ceny ręczne wygrywają z cenami z cennika.
 *  Cenniki z VAT w cenach (ceny_z_vat) są tu przeliczane na netto, więc dalej wszystko jest netto.
 *  kody: ogranicza siatki cen do podanych produktów (cenniki dostawców mają kilkanaście tysięcy cen). */
export async function wczytajKatalog(orgId: string, db: Db = pool, kody: string[] | null = null): Promise<Katalog> {
  // po kolei: na jednym połączeniu (transakcja, pula 1 na Vercelu) i tak nie pójdą równolegle
  const zapytania: [string, unknown[]][] = [
    [`select p.*, l.supplier || ' – ' || l.name as cennik, l.narzut_pct, l.rabat_pct, l.montaz_w_cenie, l.klient_brutto, l.montaz_pct, l.ceny_sprzedazy, l.vat_osoba, l.vat_firma, l.ceny_z_vat as vat_cennika,
                     coalesce((select array_agg(distinct c.grupa order by c.grupa) from price_cells c where c.product_id = p.id), '{}') as grupy
              from products p join price_lists l on l.id = p.price_list_id
              where p.org_id = $1 and l.active order by l.created_at, p.sort, p.name, p.code`, [orgId]],
    [`select f.code, f.name, f.grupa, f.products, f.price_list_id, f.max_w from fabrics f join price_lists l on l.id = f.price_list_id
              where f.org_id = $1 and l.active order by f.grupa, f.name, f.code, f.products`, [orgId]],
    [`select c.product_id, c.grupa, c.szer_do, c.wys_do, coalesce(c.cena_reczna, c.cena) as cena, c.cena_reczna is not null as reczna, c.pewnosc, l.ceny_z_vat, l.klient_brutto
              from price_cells c join products p on p.id = c.product_id join price_lists l on l.id = p.price_list_id
              where c.org_id = $1 and l.active and ($2::text[] is null or lower(p.code) = any($2))`, [orgId, kody && kody.map(x => x.trim().toLowerCase())]],
    [`select e.code, e.name, e.rodzaj, coalesce(e.wartosc_reczna, e.wartosc) as wartosc, e.product_id, e.price_list_id, e.usluga,
                     e.progi, e.wybor, e.auto_od, l.ceny_z_vat, l.klient_brutto
              from extras e left join price_lists l on l.id = e.price_list_id
              where e.org_id = $1 and (e.price_list_id is null or l.active) order by e.sort, e.name, e.code, e.product_id`, [orgId]],
  ];
  const wyniki: { rows: any[] }[] = [];
  for (const [sql, p] of zapytania) wyniki.push(await db.query(sql, p));
  const [prod, fab, cells, ext] = wyniki;

  return {
    produkty: prod.rows.map(p => ({ ...p, min_m2: num(p.min_m2), narzut_pct: Number(p.narzut_pct), rabat_pct: Number(p.rabat_pct), vat_cennika: Number(p.vat_cennika ?? 0), montaz_pct: num(p.montaz_pct), vat_osoba: num(p.vat_osoba), vat_firma: num(p.vat_firma) })) as Produkt[],
    tkaniny: fab.rows,
    komorki: cells.rows.map(({ ceny_z_vat, klient_brutto, ...c }) => ({ ...c, cena: netto(num(c.cena), ceny_z_vat, klient_brutto) })),
    dodatki: ext.rows.map(({ ceny_z_vat, klient_brutto, ...e }) => ({
      ...e, wartosc: e.rodzaj === 'procent' ? num(e.wartosc) : netto(num(e.wartosc), ceny_z_vat, klient_brutto),
      progi: e.progi?.map(([do_, v]: [number, number]) => [do_, netto(v, ceny_z_vat, klient_brutto)]) ?? null,
    })),
  };
}

/** Zwięzły opis katalogu dla AI: kody produktów, tkanin i dodatków (bez cen: ceny liczy kod). */
export function katalogDlaAI(k: Katalog) {
  if (!k.produkty.length) return 'KATALOG: pusty (brak cennika). Zapisuj produkty tak, jak je nazwał szef.';
  const lines = ['KATALOG PRODUKTÓW (pole produkt = kod):'];
  for (const p of k.produkty) {
    const zakres = p.min_w || p.max_w ? `, szer. ${p.min_w ?? '?'}–${p.max_w ?? '?'} cm, wys. ${p.min_h ?? '?'}–${p.max_h ?? '?'} cm` : '';
    const tk = p.tryb === 'szt' ? 'bez wymiarów; tkanina = kod modelu' : p.grupy.some(g => g) ? 'wymaga tkaniny' : 'bez wyboru tkaniny';
    lines.push(`- ${p.code}: ${p.name} [${p.category}] (${tk}${zakres})${p.notes ? `. ${p.notes}` : ''}`);
  }
  // dodatki tak jak kolory: jedna linia na zestaw produktów (te same dodatki ma po kilkanaście żaluzji)
  const dodatki = new Map<string, Set<string>>();
  for (const d of k.dodatki) if (!d.usluga) {
    const opis = `${d.code} = ${d.name}`;
    const kody = k.produkty.filter(p => d.product_id ? d.product_id === p.id : d.price_list_id === p.price_list_id).map(p => p.code);
    dodatki.set(opis, new Set([...(dodatki.get(opis) ?? []), ...kody]));
  }
  const zestawyDod = new Map<string, string[]>();
  for (const [opis, kody] of dodatki) {
    const z = k.produkty.filter(p => kody.has(p.code)).map(p => p.code).join(', ');
    if (z) zestawyDod.set(z, [...(zestawyDod.get(z) ?? []), opis]);
  }
  if (zestawyDod.size) {
    lines.push('DODATKI (pole dodatki = kody; w nawiasie na początku linii produkty, do których pasują; produkt może być w kilku liniach):');
    for (const [z, d] of zestawyDod) lines.push(`- (${z}) ${d.join('; ')}`);
  }
  if (k.tkaniny.length) {
    lines.push('TKANINY / KOLORY (pole tkanina = kod; w nawiasie na początku linii produkty, w których są dostępne):');
    // jedna linia na zestaw produktów: cenniki dostawców mają setki kolorów
    const zestawy = new Map<string, string[]>();
    for (const t of k.tkaniny) { const z = t.products.join(', '); zestawy.set(z, [...(zestawy.get(z) ?? []), `${t.code}: ${t.name}`]); }
    for (const [z, t] of zestawy) lines.push(`- ${z ? `(${z}) ` : ''}${t.join('; ')}`);
  }
  return lines.join('\n');
}

// ---------- panel: przegląd i ręczne poprawki ----------
export async function listCenniki(orgId: string) {
  const lists = await q(`select l.id, l.supplier, l.name, l.valid_from, l.narzut_pct::float, l.rabat_pct::float, l.ceny_z_vat::float, l.montaz_w_cenie, l.klient_brutto, l.montaz_pct::float, l.ceny_sprzedazy, l.vat_osoba::float, l.vat_firma::float, l.active, l.source, l.created_at,
                                (select count(*)::int from products p where p.price_list_id = l.id) as produkty
                         from price_lists l where l.org_id = $1 order by l.active desc, l.created_at desc`, [orgId]);
  const products = await q(`select p.id, p.price_list_id, p.code, p.name, p.category, p.tryb, p.min_m2::float, p.min_w, p.max_w, p.min_h, p.max_h, p.sort, p.notes,
                                   (select count(*)::int from price_cells c where c.product_id = p.id and c.cena_reczna is not null) as reczne,
                                   (select count(*)::int from price_cells c where c.product_id = p.id and c.pewnosc = 'niepewne') as niepewne
                            from products p where p.org_id = $1 order by p.sort, p.name`, [orgId]);
  const fabrics = await q(`select price_list_id, code, name, grupa, products, max_w from fabrics where org_id = $1 order by grupa, name`, [orgId]);
  const extras = await q(`select id, price_list_id, product_id, code, name, rodzaj, wartosc::float, wartosc_reczna::float, usluga, progi, wybor, auto_od
                          from extras where org_id = $1 order by usluga desc, sort, name`, [orgId]);
  return { lists, products, fabrics, extras };
}

export async function siatkaProduktu(orgId: string, productId: string) {
  return q(`select id, grupa, szer_do, wys_do, cena::float, cena_reczna::float, zrodlo, pewnosc, updated_by
            from price_cells where org_id = $1 and product_id = $2 order by grupa, wys_do, szer_do`, [orgId, productId]);
}

/** Ręczna korekta komórki cennika (null = wróć do ceny z cennika). */
export async function ustawCeneReczna(orgId: string, actor: string, cellId: string, cena: unknown, db: Db = pool) {
  const v = cena === null || cena === '' ? null : Number(String(cena).replace(',', '.'));
  if (v != null && (!isFinite(v) || v < 0 || v > 1e6)) throw new UserError('Zła cena.');
  const { rows: [c] } = await db.query(`update price_cells set cena_reczna = $3, updated_by = $4, updated_at = now() where id = $1 and org_id = $2
                       returning grupa, szer_do, wys_do, cena::float`, [cellId, orgId, v, actor]);
  if (!c) throw new UserError('Nie ma takiej komórki cennika.');
  await audit(db, orgId, actor, v == null ? 'Cofnięto ręczną cenę' : 'Ręczna cena w cenniku', { cellId, ...c, cena_reczna: v });
}

const STAWKI_VAT = [0, 5, 8, 23];
export async function ustawCennik(orgId: string, actor: string, id: string, d: { narzut_pct?: unknown; rabat_pct?: unknown; ceny_z_vat?: unknown; montaz_w_cenie?: unknown; klient_brutto?: unknown; montaz_pct?: unknown; vat_osoba?: unknown; vat_firma?: unknown; active?: unknown }, db: Db = pool) {
  const pct = (v: unknown) => { const n = Number(String(v).replace(',', '.')); if (!isFinite(n) || n < -50 || n > 500) throw new UserError('Zły procent.'); return n; };
  const sets: string[] = [], vals: unknown[] = [id, orgId];
  if (d.narzut_pct !== undefined) { vals.push(pct(d.narzut_pct)); sets.push(`narzut_pct = $${vals.length}`); }
  if (d.rabat_pct !== undefined) { vals.push(pct(d.rabat_pct)); sets.push(`rabat_pct = $${vals.length}`); }
  if (d.ceny_z_vat !== undefined) {
    const v = pct(d.ceny_z_vat);
    if (v < 0 || v > 30) throw new UserError('Zły VAT.');
    vals.push(v || null); sets.push(`ceny_z_vat = $${vals.length}`);
  }
  if (d.montaz_w_cenie !== undefined) { vals.push(!!d.montaz_w_cenie); sets.push(`montaz_w_cenie = $${vals.length}`); }
  if (d.klient_brutto !== undefined) { vals.push(!!d.klient_brutto); sets.push(`klient_brutto = $${vals.length}`); }
  if (d.montaz_pct !== undefined) {
    const v = pct(d.montaz_pct);
    if (v < 0 || v > 100) throw new UserError('Zły procent montażu.');
    vals.push(v || null); sets.push(`montaz_pct = $${vals.length}`);
  }
  for (const pole of ['vat_osoba', 'vat_firma'] as const) if (d[pole] !== undefined) {
    const v = d[pole] === null || d[pole] === '' ? null : Number(d[pole]);
    if (v != null && !STAWKI_VAT.includes(v)) throw new UserError('Zła stawka VAT.');
    vals.push(v); sets.push(`${pole} = $${vals.length}`);
  }
  if (d.active !== undefined) { vals.push(!!d.active); sets.push(`active = $${vals.length}`); }
  if (!sets.length) return;
  const { rowCount } = await db.query(`update price_lists set ${sets.join(', ')} where id = $1 and org_id = $2`, vals);
  if (!rowCount) throw new UserError('Nie ma takiego cennika.');
  await audit(db, orgId, actor, 'Zmieniono cennik', { id, ...d });
}

export async function ustawDodatek(orgId: string, actor: string, id: string, wartosc: unknown, db: Db = pool) {
  const v = wartosc === null || wartosc === '' ? null : Number(String(wartosc).replace(',', '.'));
  if (v != null && (!isFinite(v) || v < 0 || v > 1e5)) throw new UserError('Zła kwota.');
  const { rows: [e] } = await db.query(`update extras set wartosc_reczna = $3 where id = $1 and org_id = $2 returning code, name`, [id, orgId, v]);
  if (!e) throw new UserError('Nie ma takiego dodatku.');
  await audit(db, orgId, actor, 'Zmieniono cenę dodatku', { id, ...e, wartosc_reczna: v });
}

// ---------- przykładowy cennik (wymyślony, do testów i pokazu) ----------
const PROD = [
  // kod, nazwa, kategoria, tryb, grupy, szer progi, wys progi, baza zł, zł/m², min_m2, zakres
  { code: 'RMW', name: 'Roleta materiałowa wolnowisząca', category: 'roleta materiałowa', grupy: ['1', '2', '3', '4'], sz: [50, 70, 90, 110, 130, 150, 170, 190], wy: [100, 130, 160, 190, 220, 250], baza: 95, m2: 70, zakres: [30, 190, 40, 250] },
  { code: 'RMK', name: 'Roleta materiałowa w kasecie z prowadnicami', category: 'roleta materiałowa', grupy: ['1', '2', '3', '4'], sz: [40, 60, 80, 100, 120, 140, 160], wy: [100, 130, 160, 190, 220], baza: 165, m2: 95, zakres: [30, 160, 40, 220] },
  { code: 'DNW', name: 'Roleta dzień-noc wolnowisząca', category: 'dzień-noc', grupy: ['1', '2', '3', '4'], sz: [50, 70, 90, 110, 130, 150, 170], wy: [100, 130, 160, 190, 220, 250], baza: 130, m2: 105, zakres: [30, 170, 40, 250] },
  { code: 'DNK', name: 'Roleta dzień-noc w kasecie z prowadnicami', category: 'dzień-noc', grupy: ['1', '2', '3', '4'], sz: [40, 60, 80, 100, 120, 140, 160], wy: [100, 130, 160, 190, 220], baza: 210, m2: 125, zakres: [30, 160, 40, 220] },
  { code: 'ZAL25', name: 'Żaluzja aluminiowa 25 mm', category: 'żaluzja', grupy: [''], sz: [40, 60, 80, 100, 120, 140, 160, 180], wy: [100, 130, 160, 190, 220], baza: 85, m2: 60, zakres: [25, 180, 30, 220] },
];
const PROD_M2 = [
  { code: 'PLI', name: 'Plisa na ramę okna', category: 'plisa', grupy: { '1': 230, '2': 280, '3': 340 }, min_m2: 0.5, zakres: [20, 140, 30, 220] },
  { code: 'MOS', name: 'Moskitiera ramkowa', category: 'moskitiera', grupy: { '': 165 }, min_m2: 1, zakres: [30, 150, 30, 230] },
];
const MNOZNIK: Record<string, number> = { '': 1, '1': 1, '2': 1.18, '3': 1.38, '4': 1.62 };
const TKANINY: [string, string, string, string[]][] = [
  ['MEL-BI', 'Melisa biała', '1', ['RMW', 'RMK']], ['MEL-KR', 'Melisa kremowa', '1', ['RMW', 'RMK']], ['LEN-SZ', 'Len szary', '2', ['RMW', 'RMK']],
  ['LEN-BE', 'Len beżowy', '2', ['RMW', 'RMK']], ['BLK-GR', 'Blackout grafit', '3', ['RMW', 'RMK']], ['BLK-BI', 'Blackout biały', '3', ['RMW', 'RMK']],
  ['TER-AN', 'Termo antracyt (zaciemniająca)', '4', ['RMW', 'RMK']],
  ['DN-BI', 'Dzień-noc Basic biały', '1', ['DNW', 'DNK']], ['DN-KR', 'Dzień-noc Basic kremowy', '1', ['DNW', 'DNK']], ['DN-SZ', 'Dzień-noc Lniany szary', '2', ['DNW', 'DNK']],
  ['DN-BA', 'Dzień-noc Bambus', '3', ['DNW', 'DNK']], ['DN-BLK', 'Dzień-noc Blackout grafit', '4', ['DNW', 'DNK']],
  ['PL-BI', 'Plisa biała półprzezierna', '1', ['PLI']], ['PL-PE', 'Plisa perłowa', '2', ['PLI']], ['PL-ZAC', 'Plisa zaciemniająca szara', '3', ['PLI']],
];

const cenaSiatki = (baza: number, m2rate: number, sz: number, wy: number, g: string) => Math.round((baza + (sz * wy / 1e4) * m2rate) * MNOZNIK[g]);

export async function wgrajPrzykladowyCennik(orgId: string, actor: string) {
  return tx(async c => {
    const { rowCount } = await c.query(`select 1 from price_lists where org_id = $1 and source = 'przyklad'`, [orgId]);
    if (rowCount) throw new UserError('Przykładowy cennik już jest.');
    const { rows: [l] } = await c.query(`insert into price_lists (org_id, supplier, name, valid_from, narzut_pct, rabat_pct, source, created_by)
                                         values ($1, 'Przykładowy Dostawca', 'Cennik 2027 (przykład)', '2027-01-01', 0, 30, 'przyklad', $2) returning id`, [orgId, actor]);
    let sort = 0;
    const ids: Record<string, string> = {};
    for (const p of PROD) {
      const [a, b, cc, d] = p.zakres;
      const { rows: [r] } = await c.query(`insert into products (org_id, price_list_id, code, name, category, tryb, min_w, max_w, min_h, max_h, sort)
                                           values ($1,$2,$3,$4,$5,'siatka',$6,$7,$8,$9,$10) returning id`, [orgId, l.id, p.code, p.name, p.category, a, b, cc, d, sort++]);
      ids[p.code] = r.id;
      const vals: unknown[] = [], rows: string[] = [];
      for (const g of p.grupy) for (const sz of p.sz) for (const wy of p.wy) {
        vals.push(orgId, r.id, g, sz, wy, cenaSiatki(p.baza, p.m2, sz, wy, g));
        const n = vals.length;
        rows.push(`($${n - 5},$${n - 4},$${n - 3},$${n - 2},$${n - 1},$${n})`);
      }
      await c.query(`insert into price_cells (org_id, product_id, grupa, szer_do, wys_do, cena) values ${rows.join(',')}`, vals);
    }
    for (const p of PROD_M2) {
      const [a, b, cc, d] = p.zakres;
      const { rows: [r] } = await c.query(`insert into products (org_id, price_list_id, code, name, category, tryb, min_m2, min_w, max_w, min_h, max_h, sort)
                                           values ($1,$2,$3,$4,$5,'m2',$6,$7,$8,$9,$10,$11) returning id`, [orgId, l.id, p.code, p.name, p.category, p.min_m2, a, b, cc, d, sort++]);
      ids[p.code] = r.id;
      for (const [g, cena] of Object.entries(p.grupy))
        await c.query(`insert into price_cells (org_id, product_id, grupa, szer_do, wys_do, cena) values ($1,$2,$3,0,0,$4)`, [orgId, r.id, g, cena]);
    }
    for (const [code, name, grupa, products] of TKANINY)
      await c.query(`insert into fabrics (org_id, price_list_id, code, name, grupa, products) values ($1,$2,$3,$4,$5,$6)`, [orgId, l.id, code, name, grupa, products]);
    const ext: [string | null, string, string, string, number][] = [
      [null, 'kolor', 'Profil w kolorze (antracyt, złoty dąb)', 'procent', 12],
      ['RMK', 'silnik', 'Napęd elektryczny z pilotem', 'za_szt', 420], ['DNK', 'silnik', 'Napęd elektryczny z pilotem', 'za_szt', 420],
      ['RMW', 'zylka', 'Prowadzenie żyłką', 'za_szt', 18], ['DNW', 'zylka', 'Prowadzenie żyłką', 'za_szt', 18],
      ['ZAL25', 'drabinka', 'Drabinka taśmowa', 'za_mb', 35],
      ['PLI', 'dn', 'Plisa dzień-noc (dwa materiały)', 'procent', 25],
      ['MOS', 'szczotka', 'Uszczelka szczotkowa', 'za_mb', 12],
    ];
    let s = 0;
    for (const [prod, code, name, rodzaj, w] of ext)
      await c.query(`insert into extras (org_id, price_list_id, product_id, code, name, rodzaj, wartosc, sort) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [orgId, l.id, prod ? ids[prod] : null, code, name, rodzaj, w, s++]);
    // usługi firmy: wspólne dla wszystkich cenników (jeśli jeszcze ich nie ma)
    await c.query(`insert into extras (org_id, code, name, rodzaj, wartosc, usluga, sort) values ($1,'montaz','Montaż (za sztukę)','za_szt',60,true,0)
                   on conflict do nothing`, [orgId]);
    await audit(c, orgId, actor, 'Wgrano przykładowy cennik', { id: l.id });
    return l.id as string;
  });
}

// ---------- gotowe cenniki (lib/cenniki/*.json): dostawcy przepisani z PDF i własny cennik rolet zewnętrznych ----------
// Ceny jak w PDF (tu: z VAT 23%). Komórka: [grupa, szer. do, wys. do, cena, uwaga], uwaga 1 = podejrzenie błędu druku, 2 = ponad limit gwarancji.
interface CennikPlik {
  supplier: string; name: string; valid_from: string; vat: number | null;
  vat_osoba: number; vat_firma: number;   // stawka VAT dla klienta
  narzut_pct?: number; montaz_w_cenie?: boolean; montaz_pct?: number; ceny_sprzedazy?: boolean; source?: 'pdf' | 'reczny';   // bez nich: jak Kallipso (narzut na start, montaż w cenie)
  produkty: { code: string; name: string; category: string; tryb: string; min_m2?: number; min_w: number | null; max_w: number | null; min_h: number | null; max_h: number | null; notes: string; komorki: (string | number)[][] }[];
  tkaniny: { code: string; name: string; grupa: string; products: string[]; max_w: number | null }[];
  dodatki: { products: string[]; code: string; name: string; rodzaj: string; wartosc: number | null; progi?: number[][]; wybor?: string; auto_od?: number }[];
}
const PLIKI: Record<string, () => Promise<{ default: unknown }>> = {
  'kallipso-moskitiery': () => import('./cenniki/kallipso-moskitiery.json', { with: { type: 'json' } }),
  'kallipso-zaluzje': () => import('./cenniki/kallipso-zaluzje.json', { with: { type: 'json' } }),
  'rolety-zewnetrzne': () => import('./cenniki/rolety-zewnetrzne.json', { with: { type: 'json' } }),
};
/** Narzut na start: Sławek, 22.12.2026 („do tych cen trzeba doliczyć 30%”). Montaż jest już w tym narzucie, a klient płaci cenę brutto + 30%. Właściciel zmienia to w zakładce Cennik. */
const NARZUT_START = 30;

export async function wgrajCennikDostawcy(orgId: string, actor: string, plik: string) {
  if (!Object.hasOwn(PLIKI, plik)) throw new UserError('Nie ma takiego cennika.');
  const d = (await PLIKI[plik]()).default as CennikPlik;
  return tx(async c => {
    await c.query(`select pg_advisory_xact_lock(hashtext($1))`, [`cennik:${orgId}`]);
    const { rowCount } = await c.query(`select 1 from price_lists where org_id = $1 and supplier = $2 and name = $3`, [orgId, d.supplier, d.name]);
    if (rowCount) throw new UserError('Ten cennik już jest wgrany.');
    const { rows: [l] } = await c.query(`insert into price_lists (org_id, supplier, name, valid_from, narzut_pct, rabat_pct, ceny_z_vat, montaz_w_cenie, montaz_pct, ceny_sprzedazy, klient_brutto, source, created_by, vat_osoba, vat_firma)
                                         values ($1,$2,$3,$4,$5,0,$6,$7,$8,$9,true,$10,$11,$12,$13) returning id`,
      [orgId, d.supplier, d.name, d.valid_from, d.narzut_pct ?? NARZUT_START, d.vat, d.montaz_w_cenie ?? true, d.montaz_pct ?? null, d.ceny_sprzedazy ?? false, d.source ?? 'pdf', actor, d.vat_osoba, d.vat_firma]);
    await c.query(`insert into products (org_id, price_list_id, code, name, category, tryb, min_m2, min_w, max_w, min_h, max_h, notes, sort)
                   select $1, $2, x.code, x.name, x.category, x.tryb, x.min_m2, x.min_w, x.max_w, x.min_h, x.max_h, x.notes, x.sort
                   from jsonb_to_recordset($3::jsonb) x(code text, name text, category text, tryb text, min_m2 numeric, min_w int, max_w int, min_h int, max_h int, notes text, sort int)`,
      [orgId, l.id, JSON.stringify(d.produkty.map(({ komorki, ...p }, sort) => ({ ...p, sort })))]);
    await c.query(`insert into price_cells (org_id, product_id, grupa, szer_do, wys_do, cena, pewnosc)
                   select $1, p.id, k->>0, (k->>1)::int, (k->>2)::int, (k->>3)::numeric, case k->>4 when '1' then 'niepewne' when '2' then 'bez_gwarancji' end
                   from jsonb_array_elements($3::jsonb) x join products p on p.price_list_id = $2 and p.code = x->>'code', jsonb_array_elements(x->'komorki') k`,
      [orgId, l.id, JSON.stringify(d.produkty.map(p => ({ code: p.code, komorki: p.komorki })))]);
    await c.query(`insert into fabrics (org_id, price_list_id, code, name, grupa, products, max_w)
                   select $1, $2, x.code, x.name, x.grupa, x.products, x.max_w
                   from jsonb_to_recordset($3::jsonb) x(code text, name text, grupa text, products text[], max_w int)`, [orgId, l.id, JSON.stringify(d.tkaniny)]);
    await c.query(`insert into extras (org_id, price_list_id, product_id, code, name, rodzaj, wartosc, progi, wybor, auto_od, sort)
                   select $1, $2, p.id, x.code, x.name, x.rodzaj, x.wartosc, x.progi, x.wybor, x.auto_od, x.sort
                   from jsonb_to_recordset($3::jsonb) x(products text[], code text, name text, rodzaj text, wartosc numeric, progi jsonb, wybor text, auto_od int, sort int)
                   join products p on p.price_list_id = $2 and p.code = any(x.products)`, [orgId, l.id, JSON.stringify(d.dodatki.map((e, sort) => ({ ...e, sort })))]);
    await c.query(`insert into extras (org_id, code, name, rodzaj, wartosc, usluga, sort) values ($1,'montaz','Montaż (za sztukę)','za_szt',60,true,0) on conflict do nothing`, [orgId]);
    await audit(c, orgId, actor, 'Wgrano cennik dostawcy', { id: l.id, cennik: `${d.supplier} – ${d.name}` });
    return l.id as string;
  });
}
