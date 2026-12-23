// Dziedzina firmy roletowej: klienci, zlecenia, oferty. Wzorzec jak w service.ts: orgId zawsze, transakcja, audit(), UserError.
import { pool, q, tx, type Tx } from './db.ts';
import { audit, UserError } from './service.ts';
import { wczytajKatalog } from './cennik.ts';
import { dobierzGwarancje, kwota, policzOferte, telNorm, zl, type Pozycja, type Wyliczenie } from './wycena.ts';

type Db = Tx | typeof pool;

export const ETAPY = ['zapytanie', 'pomiar', 'wycena', 'zaakceptowana', 'material_zamowiony', 'produkcja', 'gotowe_do_montazu', 'zamontowane', 'anulowane'] as const;
export type Etap = typeof ETAPY[number];
export const ETAP_PL: Record<Etap, string> = {
  zapytanie: 'zapytanie', pomiar: 'pomiar', wycena: 'wycena', zaakceptowana: 'zaakceptowana', material_zamowiony: 'materiał zamówiony',
  produkcja: 'produkcja', gotowe_do_montazu: 'gotowe do montażu', zamontowane: 'zamontowane', anulowane: 'anulowane',
};
const STATUSY_OFERTY = ['szkic', 'gotowa', 'wyslana', 'przyjeta', 'odrzucona', 'anulowana'] as const;

// ---------- klienci ----------
export interface KlientDane { imie_nazwisko?: string | null; telefon?: string | null; adres?: string | null; firma?: boolean | null }   // firma: null = nie podano, liczymy jak dla osoby prywatnej

export async function listKlienci(orgId: string) {
  return q(`select c.id, c.name, c.phone, c.email, c.address, c.note, c.firma, c.created_at,
                   (select count(*)::int from orders o where o.client_id = c.id) as zlecenia,
                   (select max(o.created_at) from orders o where o.client_id = c.id) as ostatnie,
                   (select coalesce(sum((f.wyliczenie->>'brutto')::numeric), 0)::float from offers f where f.client_id = c.id and f.status = 'przyjeta') as obrot
            from clients c where c.org_id = $1 order by c.updated_at desc limit 500`, [orgId]);
}

/** Szukanie po telefonie (same cyfry) albo po imieniu i nazwisku / adresie. */
export async function szukajKlientow(orgId: string, fraza: string, db: Db = pool) {
  const f = fraza.trim();
  if (f.length < 2) return [];
  const tel = telNorm(f);
  const { rows } = await db.query(`select id, name, phone, address, firma from clients where org_id = $1
                                   and ((length($2) >= 5 and phone_norm like '%' || $2 || '%') or name ilike '%' || $3 || '%' or address ilike '%' || $3 || '%')
                                   order by updated_at desc limit 10`, [orgId, tel, f.replace(/[%_]/g, '')]);
  return rows as { id: string; name: string; phone: string; address: string; firma: boolean }[];
}

/** Istniejący klient po telefonie, potem po dokładnym imieniu i nazwisku (bez zakładania nowego). */
export async function istniejacyKlient(db: Db, orgId: string, k: KlientDane) {
  const tel = telNorm(String(k.telefon ?? '')), name = String(k.imie_nazwisko ?? '').trim();
  if (tel) { const { rows: [c] } = await db.query('select id from clients where org_id = $1 and phone_norm = $2 order by created_at limit 1', [orgId, tel]); if (c) return c.id as string; }
  return name ? klientPoNazwisku(db, orgId, name, tel, String(k.adres ?? '').trim()) : null;
}

/** To samo imię i nazwisko to ta sama osoba tylko wtedy, gdy telefony się nie kłócą (dwóch Janów Kowalskich z różnymi numerami = dwóch klientów). */
async function klientPoNazwisku(db: Db, orgId: string, name: string, tel: string, adres: string) {
  const { rows: [c] } = await db.query(`select id from clients where org_id = $1 and lower(name) = lower($2) and ($3 = '' or phone_norm = '')
    order by ($4 <> '' and lower(address) = lower($4)) desc, created_at limit 1`, [orgId, name, tel, adres]);
  return (c?.id as string | undefined) ?? null;
}

/** Otwarte zlecenie klienta (zapytanie / pomiar / wycena), do którego trafia nowa oferta. Pomija zlecenia, które mają już ważną ofertę. */
export async function otwarteZlecenie(db: Db, orgId: string, clientId: string, pominOferte: string | null = null) {
  const { rows: [z] } = await db.query(`select id, nr from orders where org_id = $1 and client_id = $2 and stage in ('zapytanie','pomiar','wycena')
    and not exists (select 1 from offers f where f.order_id = orders.id and f.status in ('gotowa','wyslana','przyjeta') and f.id is distinct from $3::uuid)
    order by created_at desc limit 1`, [orgId, clientId, pominOferte]);
  return z as { id: string; nr: number } | undefined;
}

/** Szkic bez zlecenia: gdy klient już jest w systemie i ma otwarte zlecenie, oferta od razu trafia pod nie. */
export async function przypnijDoZlecenia(orgId: string, actor: string, offerId: string, db: Db = pool) {
  const { rows: [o] } = await db.query(`select id, order_id, client_id, klient from offers where id = $1 and org_id = $2`, [offerId, orgId]);
  if (!o || o.order_id) return null;
  const clientId = o.client_id ?? await istniejacyKlient(db, orgId, o.klient ?? {});
  if (!clientId) return null;
  const z = await otwarteZlecenie(db, orgId, clientId, offerId);
  if (!z) return null;
  await db.query(`update offers set order_id = $3, client_id = $4 where id = $1 and org_id = $2`, [offerId, orgId, z.id, clientId]);
  await db.query(`update orders set updated_at = now() where id = $1`, [z.id]);
  await audit(db, orgId, actor, 'Oferta dopięta do zlecenia', { id: offerId, zlecenie: z.id, nr_zlecenia: z.nr });
  return z;
}

/** Klient do oferty: najpierw ten sam telefon, potem to samo imię i nazwisko (jeśli telefon się nie kłóci); inaczej nowy. */
export async function znajdzLubDodajKlienta(c: Tx, orgId: string, actor: string, k: KlientDane) {
  const name = String(k.imie_nazwisko ?? '').trim(), phone = String(k.telefon ?? '').trim(), address = String(k.adres ?? '').trim();
  const tel = telNorm(phone);
  const istId = await istniejacyKlient(c, orgId, k);
  if (istId) {
    await c.query(`update clients set phone = case when phone = '' then $3 else phone end, phone_norm = case when phone_norm = '' then $4 else phone_norm end,
                   address = case when address = '' then $5 else address end, firma = coalesce($6, firma), updated_at = now() where id = $1 and org_id = $2`, [istId, orgId, phone, tel, address, k.firma ?? null]);
    return { id: istId, nowy: false };
  }
  const { rows: [n] } = await c.query(`insert into clients (org_id, name, phone, phone_norm, address, created_by, firma) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [orgId, name || phone, phone, tel, address, actor, !!k.firma]);
  await audit(c, orgId, actor, 'Dodano klienta', { id: n.id, name: name || phone });
  return { id: n.id as string, nowy: true };
}

export async function zapiszKlienta(orgId: string, actor: string, d: { id?: string; name?: string; phone?: string; email?: string; address?: string; note?: string; firma?: boolean }, db: Db = pool) {
  const name = String(d.name ?? '').trim().slice(0, 120);
  if (!name) throw new UserError('Wpisz imię i nazwisko albo nazwę klienta.');
  const v = [name, String(d.phone ?? '').trim(), telNorm(d.phone), String(d.email ?? '').trim(), String(d.address ?? '').trim(), String(d.note ?? ''), d.firma ?? null];
  if (d.id) {
    const { rowCount } = await db.query(`update clients set name=$3, phone=$4, phone_norm=$5, email=$6, address=$7, note=$8, firma=coalesce($9, firma), updated_at=now() where id=$1 and org_id=$2`, [d.id, orgId, ...v]);
    if (!rowCount) throw new UserError('Nie ma takiego klienta.');
    await audit(db, orgId, actor, 'Zmieniono klienta', { id: d.id, name });
    return d.id;
  }
  const { rows: [n] } = await db.query(`insert into clients (org_id, name, phone, phone_norm, email, address, note, firma, created_by) values ($1,$2,$3,$4,$5,$6,$7,coalesce($8,false),$9) returning id`, [orgId, ...v, actor]);
  await audit(db, orgId, actor, 'Dodano klienta', { id: n.id, name });
  return n.id as string;
}

export async function kartaKlienta(orgId: string, id: string) {
  const [k] = await q(`select id, name, phone, email, address, note, firma, created_at, created_by from clients where id = $1 and org_id = $2`, [id, orgId]);
  if (!k) throw new UserError('Nie ma takiego klienta.');
  const [zlecenia, oferty] = await Promise.all([
    q(`select id, nr, title, stage, stage_changed_at, created_at from orders where org_id = $1 and client_id = $2 order by created_at desc`, [orgId, id]),
    q(`select id, nr, status, created_at, (wyliczenie->>'brutto')::float as brutto from offers where org_id = $1 and client_id = $2 order by created_at desc`, [orgId, id]),
  ]);
  return { ...k, zlecenia, oferty };
}

// ---------- zlecenia ----------
async function nowyNumer(c: Tx, orgId: string, table: 'orders' | 'offers') {
  await c.query('select pg_advisory_xact_lock(hashtext($1))', [`${table}:${orgId}`]);
  const { rows: [r] } = await c.query(`select coalesce(max(nr), 0) + 1 as nr from ${table} where org_id = $1`, [orgId]);
  return r.nr as number;
}

export async function noweZlecenie(c: Tx, orgId: string, actor: string, d: { client_id: string | null; title: string; address: string; stage?: Etap; note?: string }) {
  const nr = await nowyNumer(c, orgId, 'orders');
  const { rows: [o] } = await c.query(`insert into orders (org_id, nr, client_id, title, address, stage, note, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [orgId, nr, d.client_id, d.title.slice(0, 200), d.address, d.stage ?? 'zapytanie', d.note ?? '', actor]);
  await audit(c, orgId, actor, 'Nowe zlecenie', { id: o.id, nr, title: d.title });
  return { id: o.id as string, nr };
}

export async function dodajZlecenie(orgId: string, actor: string, d: { client_id?: string; klient?: KlientDane; title?: string; address?: string; stage?: string; note?: string; pomiar_at?: string | null; pomiar_user?: string | null }) {
  const title = String(d.title ?? '').trim();
  if (!title) throw new UserError('Wpisz, czego dotyczy zapytanie.');
  if (!d.client_id && !d.klient?.imie_nazwisko && !d.klient?.telefon) throw new UserError('Podaj klienta: nazwisko albo telefon.');
  const pomiar = d.pomiar_at ? czasZ(d.pomiar_at) : null;
  return tx(async c => {
    const clientId = d.client_id || (await znajdzLubDodajKlienta(c, orgId, actor, d.klient!)).id;
    const stage = pomiar ? 'pomiar' : ETAPY.includes(d.stage as Etap) ? d.stage as Etap : 'zapytanie';
    const z = await noweZlecenie(c, orgId, actor, { client_id: clientId, title, address: String(d.address ?? d.klient?.adres ?? ''), stage, note: d.note });
    if (pomiar) await ustawTermin(orgId, actor, z.id, 'pomiar', pomiar.toISOString(), d.pomiar_user ?? null, c);
    return z;
  });
}

const czasZ = (v: unknown) => {
  const t = new Date(String(v));
  if (isNaN(+t)) throw new UserError('Zła data.');
  return t;
};

/** Termin pomiaru albo montażu (data z godziną) i osoba. null kasuje termin. Umówiony pomiar przesuwa zapytanie na etap „pomiar”. */
export async function ustawTermin(orgId: string, actor: string, id: string, rodzaj: string, at: string | null, userId: string | null, db: Db = pool) {
  if (rodzaj !== 'pomiar' && rodzaj !== 'montaz') throw new UserError('Zły rodzaj terminu.');
  const t = at ? czasZ(at) : null;
  if (userId) {
    const { rows: [u] } = await db.query('select 1 from users where id = $1 and org_id = $2', [userId, orgId]);
    if (!u) throw new UserError('Nie ma takiej osoby w firmie.');
  }
  const { rows: [o] } = await db.query(`update orders set ${rodzaj}_at = $3, ${rodzaj}_user = $4, updated_at = now(),
      stage = case when $5 = 'pomiar' and $3::timestamptz is not null and stage = 'zapytanie' then 'pomiar' else stage end,
      stage_changed_at = case when $5 = 'pomiar' and $3::timestamptz is not null and stage = 'zapytanie' then now() else stage_changed_at end
    where id = $1 and org_id = $2 returning nr`, [id, orgId, t, userId, rodzaj]);
  if (!o) throw new UserError('Nie ma takiego zlecenia.');
  await audit(db, orgId, actor, rodzaj === 'pomiar' ? 'Termin pomiaru' : 'Termin montażu', { id, nr: o.nr, at: t, user: userId });
  return o.nr as number;
}

/** Karta zlecenia: historia zmian, zdjęcia z pomiaru i dokumentacja (adresy ważne godzinę). zCenami=false (zakład, monter): bez zdjęć i wpisów, na których są ceny. */
export async function kartaZlecenia(orgId: string, id: string, zCenami = true) {
  const [z] = await q(`select id from orders where id = $1 and org_id = $2`, [id, orgId]);
  if (!z) throw new UserError('Nie ma takiego zlecenia.');
  const ofertyIds = (await q<{ id: string }>(`select id from offers where order_id = $1 and org_id = $2`, [id, orgId])).map(o => o.id);
  const { listaWpisow } = await import('./dokumentacja.ts');
  const [historia, pliki, dokumentacja] = await Promise.all([
    q(`select at, actor, action, details from audit_log where org_id = $1 and (details->>'id' = $2 or details->>'id' = any($3::text[]))
       order by at desc limit 40`, [orgId, id, ofertyIds]),
    q<{ id: string; z_cenami: boolean }>(`select id, z_cenami from files where org_id = $1 and linked_type = 'zlecenie' and linked_id = $2 ${zCenami ? '' : 'and not z_cenami'} order by created_at`, [orgId, id]),
    listaWpisow(orgId, id, zCenami),
  ]);
  const { signedUrls } = await import('./storage.ts');
  const urls = await signedUrls(orgId, pliki.map(p => p.id));
  return { historia, zdjecia: pliki.map(p => urls[p.id]).filter(Boolean), zdjecia_ukryte: pliki.some(p => p.z_cenami), dokumentacja };
}

/** zCenami=false dla zakładu i montera: bez kwot ofert, za to z listą pozycji do produkcji/montażu. */
export async function listZlecenia(orgId: string, zCenami = true) {
  const rows = await q(`select o.id, o.nr, o.title, o.address, o.stage, o.stage_changed_at, o.note, o.created_at, o.updated_at,
                   o.pomiar_at, o.pomiar_user, o.montaz_at, o.montaz_user,
                   c.id as client_id, c.name as client_name, c.phone as client_phone,
                   (select json_agg(json_build_object('id', f.id, 'nr', f.nr, 'status', f.status, 'brutto', (f.wyliczenie->>'brutto')::float) order by f.created_at)
                    from offers f where f.order_id = o.id and f.status <> 'anulowana') as oferty,
                   (select json_agg(json_build_object('id', f.id, 'nr', f.nr, 'status', f.status, 'brutto', (f.wyliczenie->>'brutto')::float,
                      'created_at', f.created_at, 'approved_at', f.approved_at, 'status_at', f.status_at, 'autor', coalesce(u.name, f.created_by),
                      'z_telegrama', f.chat_id is not null or f.created_by like 'telegram:%',
                      'zastepuje', (select g.nr from offers g where g.id::text = (select r->>'zastepuje' from jsonb_array_elements(f.rozmowa) r where r->>'rodzaj' = 'korekta' limit 1)))
                      order by f.created_at desc)
                    from offers f left join users u on u.id = f.user_id where f.order_id = o.id) as historia_ofert,
                   (select f.wyliczenie->'pozycje' from offers f where f.order_id = o.id and f.status in ('przyjeta','wyslana','gotowa')
                    order by f.status = 'przyjeta' desc, f.approved_at desc limit 1) as poz,
                   (select count(*)::int from files fl where fl.org_id = o.org_id ${zCenami ? '' : 'and not fl.z_cenami'} and ((fl.linked_type = 'zlecenie' and fl.linked_id = o.id)
                      or (fl.linked_type = 'dokumentacja' and fl.linked_id in (select w.id from order_docs w where w.order_id = o.id ${zCenami ? '' : 'and not w.z_cenami'})))) as zdjecia,
                   (select count(*)::int from order_docs w where w.order_id = o.id and w.opis <> '' ${zCenami ? '' : 'and not w.z_cenami'}) as opisy
            from orders o left join clients c on c.id = o.client_id
            where o.org_id = $1 and (o.stage not in ('zamontowane', 'anulowane') or o.stage_changed_at > now() - interval '60 days')
            order by o.updated_at desc limit 300`, [orgId]);
  return rows.map(({ poz, oferty, historia_ofert, ...z }) => ({
    ...z, oferty: zCenami ? oferty : null, historia_ofert: zCenami ? historia_ofert ?? [] : [],
    pozycje: (poz ?? []).map((p: any) => ({ nazwa: p.nazwa, opis: p.opis, ilosc: p.ilosc, dodatki: (p.dodatki ?? []).map((d: any) => d.name) })),
  }));
}

export async function ustawEtap(orgId: string, actor: string, id: string, stage: string, db: Db = pool) {
  if (!ETAPY.includes(stage as Etap)) throw new UserError('Zły etap.');
  const { rows: [o] } = await db.query(`update orders set stage = $3, stage_changed_at = now(), updated_at = now() where id = $1 and org_id = $2 and stage <> $3 returning nr`, [id, orgId, stage]);
  if (o) await audit(db, orgId, actor, 'Zmieniono etap zlecenia', { id, nr: o.nr, stage });
}

/** Monter może cofnąć tylko własną pomyłkę: „zamontowane” → „gotowe do montażu”. */
export async function cofnijMontaz(orgId: string, actor: string, id: string) {
  const [z] = await q<{ stage: string }>(`select stage from orders where id = $1 and org_id = $2`, [id, orgId]);
  if (z?.stage !== 'zamontowane') throw new UserError('Cofnąć można tylko zlecenie oznaczone jako zamontowane.');
  await ustawEtap(orgId, actor, id, 'gotowe_do_montazu');
}

/** Przesuwa zlecenie tylko do przodu (np. przy korekcie oferty zlecenie w produkcji nie wraca na „wycena”). */
export async function ustawEtapDalej(orgId: string, actor: string, id: string, stage: Etap, db: Db = pool) {
  const { rows: [z] } = await db.query(`select stage from orders where id = $1 and org_id = $2`, [id, orgId]);
  if (!z || z.stage === 'anulowane' || ETAPY.indexOf(z.stage) >= ETAPY.indexOf(stage)) return;
  await ustawEtap(orgId, actor, id, stage, db);
}

export async function zapiszZlecenie(orgId: string, actor: string, d: { id: string; title?: string; address?: string; note?: string }) {
  const { rowCount } = await pool.query(`update orders set title = coalesce($3, title), address = coalesce($4, address), note = coalesce($5, note), updated_at = now()
                                         where id = $1 and org_id = $2`, [d.id, orgId, d.title ?? null, d.address ?? null, d.note ?? null]);
  if (!rowCount) throw new UserError('Nie ma takiego zlecenia.');
  await audit(pool, orgId, actor, 'Zmieniono zlecenie', d);
}

// ---------- oferty ----------
export interface Oferta {
  id: string; org_id: string; nr: number | null; status: typeof STATUSY_OFERTY[number]; order_id: string | null; client_id: string | null;
  klient: KlientDane; pozycje: Pozycja[]; montaz: boolean | null; rabat_pct: number; vat_pct: number; uwagi: string;
  rabat_zl: number; cena_koncowa: number | null; vat_reczny: number | null; wazna_dni: number | null;
  wyliczenie: Wyliczenie; pytanie: string | null; rozmowa: { kto: string; rodzaj: string; tekst: string; at: string; zastepuje?: string }[];
  photo_ids: string[]; chat_id: string | null; tg_message_id: string | null; created_at: string; updated_at: string; approved_at: string | null; status_at: string;
}
const liczba = (v: unknown) => v == null ? null : Number(v);
const OF = (o: any): Oferta => ({ ...o, rabat_pct: Number(o.rabat_pct), vat_pct: Number(o.vat_pct), rabat_zl: Number(o.rabat_zl ?? 0), cena_koncowa: liczba(o.cena_koncowa), vat_reczny: liczba(o.vat_reczny) });

export async function pobierzOferte(orgId: string, id: string, db: Db = pool, lock = false) {
  const { rows: [o] } = await db.query(`select * from offers where id = $1 and org_id = $2${lock ? ' for update' : ''}`, [id, orgId]);
  return o ? OF(o) : null;
}

/** Przeliczenie z aktualnym cennikiem i zapis wyniku. Gdy na ofercie nie podano, czy klient to firma, bierzemy to z bazy klientów (stawka VAT). */
export async function przelicz(db: Db, orgId: string, o: Pick<Oferta, 'id' | 'pozycje' | 'montaz' | 'rabat_pct' | 'rabat_zl' | 'cena_koncowa' | 'vat_pct' | 'vat_reczny' | 'klient'>) {
  if (o.klient.firma == null && (o.klient.imie_nazwisko || o.klient.telefon)) {
    const klientId = await istniejacyKlient(db, orgId, o.klient);
    const { rows: [c] } = klientId ? await db.query('select firma from clients where id = $1', [klientId]) : { rows: [] };
    if (c?.firma) {
      o.klient = { ...o.klient, firma: true };
      await db.query('update offers set klient = $3 where id = $1 and org_id = $2', [o.id, orgId, JSON.stringify(o.klient)]);
    }
  }
  const k = await wczytajKatalog(orgId, db, o.pozycje.flatMap(p => p.produkt ?? []));
  let w = policzOferte(k, o);
  // „zrób za 3000”: gdy wszystkie ceny są już znane, zamieniamy cenę końcową na rabat kwotowy
  if (o.cena_koncowa != null && !w.braki.some(b => b.startsWith('Pozycja') || /montażem|Co wyceniamy/.test(b)) && !w.do_uzupelnienia) {
    const cena = o.cena_koncowa, pelna = policzOferte(k, { ...o, rabat_pct: 0, rabat_zl: 0 }).brutto;
    if (cena <= pelna) { o.rabat_pct = 0; o.rabat_zl = zl(pelna - cena); w = policzOferte(k, o); }
    else w.uwagi_oferty = [`Cena ${kwota(cena)} jest wyższa niż z cennika (${kwota(pelna)}), więc jej nie wpisałem. Możesz podać wyższą cenę przy konkretnej pozycji.`];
    o.cena_koncowa = null;
    await db.query('update offers set rabat_pct = $3, rabat_zl = $4, cena_koncowa = null where id = $1 and org_id = $2', [o.id, orgId, o.rabat_pct, o.rabat_zl]);
  }
  const { rows: [s] } = await db.query('select gwarancje from settings where org_id = $1', [orgId]);
  w.gwarancje = dobierzGwarancje(w, s?.gwarancje ?? []);
  await db.query('update offers set wyliczenie = $3, updated_at = now() where id = $1 and org_id = $2', [o.id, orgId, JSON.stringify(w)]);
  return w;
}

const czyscPozycje = (p: any[]): Pozycja[] => (Array.isArray(p) ? p : []).slice(0, 60).map(x => {
  const n = (v: unknown) => (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v));
  return {
    pomieszczenie: x?.pomieszczenie ? String(x.pomieszczenie).slice(0, 60) : null, produkt: x?.produkt ? String(x.produkt).slice(0, 40) : null,
    tkanina: x?.tkanina ? String(x.tkanina).slice(0, 60) : null, szer_cm: n(x?.szer_cm), wys_cm: n(x?.wys_cm), ilosc: n(x?.ilosc),
    dodatki: Array.isArray(x?.dodatki) ? x.dodatki.map(String).slice(0, 10) : [], uwagi: x?.uwagi ? String(x.uwagi).slice(0, 300) : null, cena_reczna: n(x?.cena_reczna),
    ...(n(x?.cena_brutto) != null && { cena_brutto: n(x.cena_brutto) }),
    ...(n(x?.razem_m2) != null && { razem_m2: n(x.razem_m2), napedow: n(x.napedow) }),
  };
});

/** Nowa oferta z panelu (szkic). */
export async function nowaOferta(orgId: string, actor: string, userId: string | null, d: { client_id?: string; order_id?: string } = {}) {
  const [s] = await q(`select vat_pct from settings where org_id = $1`, [orgId]);
  let klient: KlientDane = {};
  if (d.client_id) {
    const [c] = await q(`select name, phone, address, firma from clients where id = $1 and org_id = $2`, [d.client_id, orgId]);
    if (c) klient = { imie_nazwisko: c.name, telefon: c.phone, adres: c.address, firma: c.firma || null };
  }
  let orderId = d.order_id || null;
  if (orderId) {
    const [z] = await q(`select client_id from orders where id = $1 and org_id = $2`, [orderId, orgId]);
    if (!z) throw new UserError('Nie ma takiego zlecenia.');
    if (!d.client_id && z.client_id) { d.client_id = z.client_id; const [c] = await q(`select name, phone, address, firma from clients where id = $1`, [z.client_id]); if (c) klient = { imie_nazwisko: c.name, telefon: c.phone, adres: c.address, firma: c.firma || null }; }
  } else if (d.client_id) {
    // oferta dla klienta: trafia do jego otwartego zlecenia, a gdy takiego nie ma, zakładamy nowe
    orderId = (await otwarteZlecenie(pool, orgId, d.client_id))?.id
      ?? (await tx(c => noweZlecenie(c, orgId, actor, { client_id: d.client_id!, title: 'Oferta', address: klient.adres ?? '', stage: 'wycena' }))).id;
  }
  const [o] = await q(`insert into offers (org_id, client_id, order_id, klient, vat_pct, user_id, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning *`,
    [orgId, d.client_id || null, orderId, JSON.stringify(klient), s?.vat_pct ?? 8, userId, actor]);
  await przelicz(pool, orgId, OF(o));
  await audit(pool, orgId, actor, 'Nowa oferta (szkic)', { id: o.id });
  return o.id as string;
}

/** Szkic staje się bieżącą wyceną w rozmowie Telegram (chatId = null odpina). Poprzedni szkic rozmowy zostaje w panelu. */
export async function szkicDoRozmowy(orgId: string, id: string, chatId: number) {
  await tx(async c => {
    await c.query(`update offers set chat_id = null where chat_id = $1 and status = 'szkic' and id <> $2`, [chatId, id]);
    await c.query(`update offers set chat_id = $3, tg_message_id = case when chat_id is distinct from $3 then null else tg_message_id end, updated_at = now() where id = $1 and org_id = $2 and status = 'szkic'`, [id, orgId, chatId]);
  });
}

/** Nowy szkic z tymi samymi produktami i warunkami, ale bez klienta („taka sama jak dla Kowalskiego”). */
export async function kopiaOferty(orgId: string, actor: string, userId: string | null, id: string) {
  const k = await pobierzOferte(orgId, id);
  if (!k) throw new UserError('Nie ma takiej oferty.');
  const start = [{ kto: 'bot', rodzaj: 'kopia', tekst: `Kopia oferty${k.nr ? ` nr ${k.nr}` : ''} (${k.klient.imie_nazwisko ?? 'bez klienta'}). Trzeba podać nowego klienta.`, at: new Date().toISOString() }];
  const [{ id: nowy }] = await q<{ id: string }>(`insert into offers (org_id, user_id, pozycje, montaz, rabat_pct, rabat_zl, vat_pct, rozmowa, created_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [orgId, userId, JSON.stringify(k.pozycje), k.montaz, k.rabat_pct, k.rabat_zl, k.vat_pct, JSON.stringify(start), actor]);
  await przelicz(pool, orgId, (await pobierzOferte(orgId, nowy))!);
  await audit(pool, orgId, actor, 'Kopia oferty (szkic)', { id: nowy, z: k.id, nr: k.nr });
  return nowy;
}

/** Korekta zatwierdzonej oferty (panel i bot): nowy szkic z tymi samymi danymi, w tym samym zleceniu; po zatwierdzeniu zastąpi poprzednią. Odrzucona zostaje w historii jako odrzucona. */
export async function korektaOferty(orgId: string, actor: string, userId: string | null, id: string) {
  const k = await pobierzOferte(orgId, id);
  if (!k) throw new UserError('Nie ma takiej oferty.');
  if (!['gotowa', 'wyslana', 'przyjeta', 'odrzucona'].includes(k.status)) throw new UserError('Tej oferty nie można poprawić: jest anulowana albo to jeszcze szkic.');
  const [jest] = await q(`select id from offers where org_id = $1 and status = 'szkic' and rozmowa @> $2::jsonb`, [orgId, JSON.stringify([{ rodzaj: 'korekta', zastepuje: k.id }])]);
  if (jest) return jest.id as string;
  const nr = `${k.nr}/${new Date(k.approved_at ?? Date.now()).getFullYear()}`;
  const start = [{ kto: 'szef', rodzaj: 'korekta', tekst: `Korekta oferty nr ${nr}`, at: new Date().toISOString(), zastepuje: k.id }];
  const [{ id: nowy }] = await q<{ id: string }>(`insert into offers (org_id, user_id, client_id, order_id, klient, pozycje, montaz, rabat_pct, vat_pct, uwagi, photo_ids, rozmowa, created_by, rabat_zl, vat_reczny, wazna_dni)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
    [orgId, userId, k.client_id, k.order_id, JSON.stringify(k.klient), JSON.stringify(k.pozycje), k.montaz, k.rabat_pct, k.vat_pct, k.uwagi, k.photo_ids, JSON.stringify(start), actor, k.rabat_zl, k.vat_reczny, k.wazna_dni]);
  const o = (await pobierzOferte(orgId, nowy))!;
  await przelicz(pool, orgId, o);
  await audit(pool, orgId, actor, 'Korekta oferty (szkic)', { id: nowy, zastepuje: k.id, nr: k.nr });
  return nowy;
}

/** Zmiany w ofercie z panelu: klient, pozycje, montaż, rabat, VAT, uwagi. Tylko szkic i gotowa (przed wysłaniem). */
export async function zapiszOferte(orgId: string, actor: string, d: { id: string; klient?: KlientDane; pozycje?: unknown[]; montaz?: boolean | null; rabat_pct?: unknown; vat_pct?: unknown; uwagi?: string; rabat_zl?: unknown; vat_reczny?: number | null; wazna_dni?: number | null }) {
  return tx(async c => {
    const o = await pobierzOferte(orgId, d.id, c, true);
    if (!o) throw new UserError('Nie ma takiej oferty.');
    if (!['szkic', 'gotowa'].includes(o.status)) throw new UserError('Tej oferty nie można już zmieniać (jest wysłana albo zamknięta).');
    const pct = (v: unknown, def: number, max: number) => { if (v === undefined) return def; const n = Number(String(v).replace(',', '.')); if (!isFinite(n) || n < 0 || n > max) throw new UserError('Zły procent.'); return n; };
    const kwotaZ = (v: unknown) => { const n = Number(String(v ?? 0).replace(',', '.')); if (!isFinite(n) || n < 0 || n > 1e6) throw new UserError('Zła kwota rabatu.'); return zl(n); };
    const n: Oferta = {
      ...o,
      klient: d.klient ? { imie_nazwisko: d.klient.imie_nazwisko?.trim() || null, telefon: d.klient.telefon?.trim() || null, adres: d.klient.adres?.trim() || null, firma: d.klient.firma ?? null } : o.klient,
      pozycje: d.pozycje ? czyscPozycje(d.pozycje) : o.pozycje,
      montaz: d.montaz === undefined ? o.montaz : d.montaz,
      rabat_pct: pct(d.rabat_pct, o.rabat_pct, 50), vat_pct: pct(d.vat_pct, o.vat_pct, 23),
      rabat_zl: d.rabat_zl === undefined ? o.rabat_zl : kwotaZ(d.rabat_zl), vat_reczny: d.vat_reczny === undefined ? o.vat_reczny : d.vat_reczny == null || ![0, 5, 8, 23].includes(Number(d.vat_reczny)) ? null : Number(d.vat_reczny),
      wazna_dni: d.wazna_dni === undefined ? o.wazna_dni : d.wazna_dni ? Math.min(365, Math.max(1, Math.round(Number(d.wazna_dni)) || 14)) : null,
      uwagi: d.uwagi === undefined ? o.uwagi : String(d.uwagi).slice(0, 2000),
    };
    await c.query(`update offers set klient = $3, pozycje = $4, montaz = $5, rabat_pct = $6, vat_pct = $7, uwagi = $8, rabat_zl = $9, vat_reczny = $10, wazna_dni = $11 where id = $1 and org_id = $2`,
      [o.id, orgId, JSON.stringify(n.klient), JSON.stringify(n.pozycje), n.montaz, n.rabat_pct, n.vat_pct, n.uwagi, n.rabat_zl, n.vat_reczny, n.wazna_dni]);
    const w = await przelicz(c, orgId, n);
    await audit(c, orgId, actor, 'Zmieniono ofertę', { id: o.id });
    return w;
  });
}

/** Zatwierdzenie szkicu: klient (istniejący albo nowy) + zlecenie na etapie „wycena” + numer oferty. Zdjęcia trafiają do zlecenia. */
export async function zatwierdzOferte(orgId: string, actor: string, id: string) {
  return tx(async c => {
    const o = await pobierzOferte(orgId, id, c, true);
    if (!o) throw new UserError('Nie ma takiej oferty.');
    if (o.status !== 'szkic') throw new UserError(o.status === 'anulowana' ? 'Ta oferta została anulowana.' : 'Oferta jest już zatwierdzona.');
    const w = await przelicz(c, orgId, o);
    const blokuje = w.braki.filter(b => !/montażem/.test(b));
    if (blokuje.length) throw new UserError(`Brakuje: ${blokuje[0]}`);
    const klient = o.client_id ? { id: o.client_id } : await znajdzLubDodajKlienta(c, orgId, actor, o.klient);
    if (o.client_id && o.klient.firma != null) await c.query('update clients set firma = $3 where id = $1 and org_id = $2', [o.client_id, orgId, o.klient.firma]);
    let orderId = o.order_id;
    if (!orderId) {
      // zapytanie / pomiar tego klienta już jest w systemie: oferta trafia do niego zamiast tworzyć nowe zlecenie
      orderId = (await otwarteZlecenie(c, orgId, klient.id, id))?.id ?? null;
    }
    if (!orderId) {
      const title = [...new Set(w.pozycje.map(p => p.nazwa.replace(/ \(.*\)$/, '')))].slice(0, 3).join(', ') || 'Oferta';
      orderId = (await noweZlecenie(c, orgId, actor, { client_id: klient.id, title, address: o.klient.adres ?? '', stage: 'wycena' })).id;
    } else await ustawEtapDalej(orgId, actor, orderId, 'wycena', c);
    const nr = await nowyNumer(c, orgId, 'offers');
    await c.query(`update offers set status = 'gotowa', nr = $3, client_id = $4, order_id = $5, approved_by = $6, approved_at = now(), status_at = now(), pytanie = null, wazna_dni = coalesce(wazna_dni, (select oferta_wazna_dni from settings where org_id = $2))
                   where id = $1 and org_id = $2`, [id, orgId, nr, klient.id, orderId, actor]);
    if (o.photo_ids.length) await c.query(`update files set linked_type = 'zlecenie', linked_id = $3 where org_id = $1 and id = any($2::uuid[])`, [orgId, o.photo_ids, orderId]);
    await audit(c, orgId, actor, 'Zatwierdzono ofertę', { id, nr, brutto: w.brutto });
    // korekta: poprzednia wersja przestaje obowiązywać
    const zast = o.rozmowa.find(r => r.rodzaj === 'korekta')?.zastepuje;
    if (zast) {
      const { rows: [s] } = await c.query(`update offers set status = 'anulowana', status_at = now() where id = $1 and org_id = $2 and status in ('gotowa','wyslana','przyjeta') returning nr`, [zast, orgId]);
      if (s) await audit(c, orgId, actor, 'Oferta zastąpiona korektą', { id: zast, nr: s.nr, przez: nr });
    }
    return { nr, order_id: orderId, client_id: klient.id, wyliczenie: w };
  });
}

/** gotowa → wyslana → przyjeta / odrzucona; anulowana dla szkicu. Przyjęta przesuwa zlecenie na „zaakceptowana”. */
export async function ustawStatusOferty(orgId: string, actor: string, id: string, status: string, db?: Tx) {
  const dozwolone: Record<string, string[]> = { szkic: ['anulowana'], gotowa: ['wyslana', 'przyjeta', 'odrzucona', 'anulowana'], wyslana: ['przyjeta', 'odrzucona', 'gotowa', 'anulowana'], przyjeta: ['wyslana', 'anulowana'], odrzucona: ['wyslana', 'anulowana'] };
  const run = async (c: Tx) => {
    const o = await pobierzOferte(orgId, id, c, true);
    if (!o) throw new UserError('Nie ma takiej oferty.');
    if (!dozwolone[o.status]?.includes(status)) throw new UserError('Nie można zmienić statusu tej oferty w ten sposób.');
    await c.query(`update offers set status = $3, status_at = now(), chat_id = case when $3 = 'anulowana' then null else chat_id end where id = $1 and org_id = $2`, [id, orgId, status]);
    if (o.order_id && status === 'przyjeta') await ustawEtapDalej(orgId, actor, o.order_id, 'zaakceptowana', c);
    // cofnięcie przyjęcia: zlecenie wraca na „wycena” tylko gdy nic jeszcze nie ruszyło (materiał, produkcja zostają)
    if (o.order_id && o.status === 'przyjeta') await c.query(`update orders set stage = 'wycena', stage_changed_at = now(), updated_at = now() where id = $1 and org_id = $2 and stage = 'zaakceptowana'`, [o.order_id, orgId]);
    await audit(c, orgId, actor, 'Status oferty', { id, nr: o.nr, status });
    return o;
  };
  return db ? run(db) : tx(run);
}

export async function listOferty(orgId: string) {
  return q(`select f.id, f.nr, f.status, f.order_id, f.client_id, f.klient, f.pozycje, f.montaz, f.rabat_pct::float, f.vat_pct::float, f.rabat_zl::float, f.vat_reczny::float, f.wazna_dni, f.uwagi, f.wyliczenie,
                   f.pytanie, f.rozmowa, f.photo_ids, f.chat_id is not null as z_telegrama, f.created_at, f.updated_at, f.approved_at, f.approved_by, f.status_at,
                   u.name as autor, o.nr as zlecenie_nr
            from offers f left join users u on u.id = f.user_id left join orders o on o.id = f.order_id
            where f.org_id = $1 and (f.status in ('szkic','gotowa','wyslana') or f.status_at > now() - interval '30 days'
              or (o.stage not in ('zamontowane', 'anulowane') or o.stage_changed_at > now() - interval '60 days'))
            order by f.status = 'szkic' desc, f.updated_at desc limit 400`, [orgId]);
}

// ---------- zadania automatyczne (reguły: tanie i pewne) ----------
export async function regulyRolety(orgId: string) {
  const out: { key: string; title: string; note: string }[] = [];
  const bezOdp = await q(`select f.id, f.nr, coalesce(c.name, f.klient->>'imie_nazwisko') as kto, coalesce(c.phone, f.klient->>'telefon') as tel
                          from offers f left join clients c on c.id = f.client_id
                          where f.org_id = $1 and f.status in ('gotowa','wyslana') and f.status_at < now() - interval '3 days'`, [orgId]);
  for (const o of bezOdp) out.push({ key: `oferta-bez-odp:${o.id}`, title: `Zadzwoń: ${o.kto ?? 'klient'} – oferta nr ${o.nr} bez odpowiedzi`, note: o.tel ? `Tel. ${o.tel}` : '' });
  const szkice = await q(`select id, coalesce(klient->>'imie_nazwisko', klient->>'telefon') as kto from offers
                          where org_id = $1 and status = 'szkic' and updated_at < now() - interval '1 day' and pozycje <> '[]'::jsonb`, [orgId]);
  for (const s of szkice) out.push({ key: `szkic:${s.id}`, title: `Dokończ wycenę${s.kto ? ': ' + s.kto : ''} (szkic oferty)`, note: 'Szkic czeka dłużej niż dobę.' });
  const pomiar = await q(`select o.id, o.nr, c.name from orders o left join clients c on c.id = o.client_id
                          where o.org_id = $1 and o.stage = 'pomiar' and coalesce(o.pomiar_at, o.stage_changed_at) < now() - interval '2 days'
                          and not exists (select 1 from offers f where f.order_id = o.id and f.status <> 'anulowana')`, [orgId]);
  const bezTerminu = await q(`select o.id, o.nr, c.name, c.phone from orders o left join clients c on c.id = o.client_id
                          where o.org_id = $1 and o.stage = 'zapytanie' and o.pomiar_at is null and o.created_at < now() - interval '1 day'`, [orgId]);
  for (const o of bezTerminu) out.push({ key: `umow-pomiar:${o.id}`, title: `Umów pomiar: ${o.name ?? 'zlecenie nr ' + o.nr}`, note: o.phone ? `Tel. ${o.phone}` : 'Zapytanie bez terminu pomiaru.' });
  const montazBez = await q(`select o.id, o.nr, c.name, c.phone from orders o left join clients c on c.id = o.client_id
                          where o.org_id = $1 and o.stage = 'gotowe_do_montazu' and o.montaz_at is null and o.stage_changed_at < now() - interval '2 days'`, [orgId]);
  for (const o of montazBez) out.push({ key: `umow-montaz:${o.id}`, title: `Umów montaż: ${o.name ?? 'zlecenie nr ' + o.nr}`, note: o.phone ? `Tel. ${o.phone}` : 'Gotowe do montażu, brak terminu.' });
  const material = await q(`select o.id, o.nr, c.name from orders o left join clients c on c.id = o.client_id
                          where o.org_id = $1 and o.stage = 'zaakceptowana' and o.stage_changed_at < now() - interval '2 days'`, [orgId]);
  for (const o of material) out.push({ key: `zamow-material:${o.id}`, title: `Zamów materiał: ${o.name ?? 'zlecenie nr ' + o.nr}`, note: 'Oferta przyjęta ponad 2 dni temu, materiał niezamówiony.' });
  for (const o of pomiar) out.push({ key: `pomiar-bez-wyceny:${o.id}`, title: `Wycena po pomiarze: ${o.name ?? 'zlecenie nr ' + o.nr}`, note: 'Pomiar zrobiony ponad 2 dni temu, brak oferty.' });
  return out;
}
