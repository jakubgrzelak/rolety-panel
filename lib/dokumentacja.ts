// Dokumentacja zlecenia: zdjęcia, PDF-y i opisy przypięte do zlecenia. Wspólne dla bota (lib/dokumentacja-bot.ts) i panelu.
// Wpis z cenami (z_cenami) widzą tylko właściciel i biuro.
import { pool, q, tx, type Tx } from './db.ts';
import { audit, UserError } from './service.ts';
import { signedUrls, upload, usunPliki } from './storage.ts';

type Db = Tx | typeof pool;
export interface Plik { id: string; url: string | null; pdf: boolean; nazwa: string }
export interface Wpis { id: string; opis: string; z_cenami: boolean; source: string; created_by: string; created_at: string; pliki: Plik[] }

export async function dodajWpis(c: Db, orgId: string, actor: string, d: { order_id: string; opis: string; z_cenami: boolean; pliki: string[]; source: 'telegram' | 'panel' }) {
  const opis = d.opis.trim().slice(0, 4000);
  if (!opis && !d.pliki.length) throw new UserError('Dodaj zdjęcie albo opis.');
  const { rows: [z] } = await c.query(`update orders set updated_at = now() where id = $1 and org_id = $2 returning nr`, [d.order_id, orgId]);
  if (!z) throw new UserError('Nie ma takiego zlecenia.');
  const { rows: [w] } = await c.query(
    `insert into order_docs (org_id, order_id, opis, source, created_by, z_cenami)
     values ($1,$2,$3,$4,$5, $6 or exists (select 1 from files where org_id = $1 and id = any($7::uuid[]) and z_cenami)) returning id, z_cenami`,
    [orgId, d.order_id, opis, d.source, actor, d.z_cenami, d.pliki]);
  await dopnijPliki(c, orgId, w.id, d.pliki);
  await audit(c, orgId, actor, 'Dodano do dokumentacji', { id: d.order_id, nr: z.nr, wpis: w.id, pliki: d.pliki.length });
  return { id: w.id as string, nr: z.nr as number, z_cenami: w.z_cenami as boolean };
}

export const dopnijPliki = (c: Db, orgId: string, wpisId: string, ids: string[]) =>
  c.query(`update files set linked_type = 'dokumentacja', linked_id = $3 where org_id = $1 and id = any($2::uuid[])`, [orgId, ids, wpisId]);

/** Usuwa wpis razem z plikami w Storage (miejsce kosztuje). */
export async function usunWpis(orgId: string, actor: string, id: string) {
  const pliki = await tx(async c => {
    const { rows: [w] } = await c.query(`delete from order_docs where id = $1 and org_id = $2 returning order_id`, [id, orgId]);
    if (!w) throw new UserError('Tego wpisu już nie ma.');
    const { rows } = await c.query(`delete from files where org_id = $1 and linked_type = 'dokumentacja' and linked_id = $2 returning path`, [orgId, id]);
    await c.query(`update proposals set photo_ids = '{}' where org_id = $1 and action = 'dokumentacja' and result->>'id' = $2`, [orgId, id]);
    await c.query(`update orders set updated_at = now() where id = $1`, [w.order_id]);
    await audit(c, orgId, actor, 'Usunięto z dokumentacji', { id: w.order_id, wpis: id });
    return rows.map(r => r.path as string);
  });
  await usunPliki(pliki);
}

export async function przeniesWpis(c: Db, orgId: string, actor: string, id: string, orderId: string) {
  const { rows: [z] } = await c.query(`select nr from orders where id = $1 and org_id = $2`, [orderId, orgId]);
  if (!z) throw new UserError('Nie ma takiego zlecenia.');
  const { rows: [stary] } = await c.query(`select order_id from order_docs where id = $1 and org_id = $2 for update`, [id, orgId]);
  if (!stary) throw new UserError('Tego wpisu już nie ma.');
  await c.query(`update order_docs set order_id = $2 where id = $1`, [id, orderId]);
  await c.query(`update orders set updated_at = now() where id = any($1::uuid[])`, [[stary.order_id, orderId]]);
  await audit(c, orgId, actor, 'Przeniesiono dokumentację', { id: orderId, nr: z.nr, wpis: id, z: stary.order_id });
}

/** Czy zakład i monter widzą wpis (zCenami = nie widzą). */
export async function ustawCeny(orgId: string, actor: string, id: string, zCenami: boolean) {
  await tx(async c => {
    const { rows: [w] } = await c.query(`update order_docs set z_cenami = $3 where id = $1 and org_id = $2 returning order_id`, [id, orgId, zCenami]);
    if (!w) throw new UserError('Tego wpisu już nie ma.');
    await c.query(`update files set z_cenami = $3 where org_id = $1 and linked_type = 'dokumentacja' and linked_id = $2`, [orgId, id, zCenami]);
    await c.query(`update orders set updated_at = now() where id = $1`, [w.order_id]);
    await audit(c, orgId, actor, zCenami ? 'Dokumentacja ukryta przed zakładem' : 'Dokumentacja widoczna dla zakładu', { id: w.order_id, wpis: id });
  });
}
/** To samo dla wszystkich zdjęć z pomiaru w zleceniu. */
export async function ustawCenyPomiaru(orgId: string, actor: string, orderId: string, zCenami: boolean) {
  await q(`update files set z_cenami = $3 where org_id = $1 and linked_type = 'zlecenie' and linked_id = $2`, [orgId, orderId, zCenami]);
  await q(`update orders set updated_at = now() where id = $1 and org_id = $2`, [orderId, orgId]);
  await audit(pool, orgId, actor, zCenami ? 'Zdjęcia z pomiaru ukryte przed zakładem' : 'Zdjęcia z pomiaru widoczne dla zakładu', { id: orderId });
}

export async function listaWpisow(orgId: string, orderId: string, zCenami: boolean): Promise<Wpis[]> {
  const wpisy = await q(`select w.id, w.opis, w.z_cenami, w.source, w.created_by, w.created_at,
      coalesce((select json_agg(json_build_object('id', f.id, 'mime', f.mime, 'nazwa', f.nazwa) order by f.created_at) from files f
                where f.org_id = w.org_id and f.linked_type = 'dokumentacja' and f.linked_id = w.id), '[]') as pliki
    from order_docs w where w.org_id = $1 and w.order_id = $2 ${zCenami ? '' : 'and not w.z_cenami'} order by w.created_at desc`, [orgId, orderId]);
  const urls = await signedUrls(orgId, wpisy.flatMap(w => w.pliki.map((p: any) => p.id)));
  return wpisy.map(w => ({ ...w, pliki: w.pliki.map((p: any) => ({ id: p.id, url: urls[p.id] ?? null, pdf: p.mime === 'application/pdf', nazwa: p.nazwa })) }));
}

const MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
/** Monter dokłada pliki tylko do wpisu, który sam zaczął (i który nie jest ukryty z powodu cen). */
export const czyMojWpis = async (orgId: string, actor: string, id: string) =>
  (await q(`select 1 from order_docs where id::text = $1 and org_id = $2 and created_by = $3 and not z_cenami`, [id, orgId, actor])).length > 0;
/** Wpis z panelu. Kolejne pliki tego samego wpisu dochodzą osobnymi żądaniami (limit 4,5 MB na żądanie na Vercelu). */
export async function dodajZPanelu(orgId: string, actor: string, d: { order_id?: string; wpis_id?: string; opis?: string; z_cenami?: boolean; plik?: { nazwa?: string; mime?: string; b64?: string } | null }) {
  const [z] = await q(`select 1 from orders where id = $1 and org_id = $2`, [d.order_id, orgId]);
  if (!z) throw new UserError('Nie ma takiego zlecenia.');
  if (d.wpis_id && !(await q(`select 1 from order_docs where id = $1 and org_id = $2 and order_id = $3`, [d.wpis_id, orgId, d.order_id])).length) throw new UserError('Tego wpisu już nie ma.');
  const ids: string[] = [];
  if (d.plik) {
    const mime = String(d.plik.mime ?? '');
    if (!MIME.includes(mime)) throw new UserError('Można dodać zdjęcie (JPG, PNG) albo PDF.');
    const f = await upload(orgId, Buffer.from(String(d.plik.b64 ?? ''), 'base64'), mime, { createdBy: actor, source: 'panel', nazwa: d.plik.nazwa });
    ids.push(f.id);
  }
  if (!d.wpis_id) return (await tx(c => dodajWpis(c, orgId, actor, { order_id: d.order_id!, opis: String(d.opis ?? ''), z_cenami: !!d.z_cenami, pliki: ids, source: 'panel' }))).id;
  await dopnijPliki(pool, orgId, d.wpis_id, ids);
  await q(`update orders set updated_at = now() where id = $1 and org_id = $2`, [d.order_id, orgId]);
  return d.wpis_id;
}
