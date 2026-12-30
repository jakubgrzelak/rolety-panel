// Usuwanie na stałe: klient (ze zleceniami i ofertami), zlecenie (z ofertami i dokumentacją), zamknięta oferta, szybka wycena.
// Podgląd i usuwanie liczą zakres tą samą funkcją, więc pytanie w panelu mówi dokładnie o tym, co zniknie.
import { pool, tx, type Tx } from './db.ts';
import { audit, UserError } from './service.ts';
import { usunPliki } from './storage.ts';
import type { Rodzaj, Zniknie } from './usuwanie-tekst.ts';

type Db = Tx | typeof pool;
interface Zakres { nazwa: string; nr: number | null; klienci: string[]; zlecenia: string[]; oferty: string[]; zadania: string[]; pliki: { id: string; path: string }[]; zlecenieOferty: string | null; zniknie: Zniknie }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ids = (r: { rows: any[] }) => r.rows.map(x => x.id as string);

async function zakres(db: Db, orgId: string, rodzaj: Rodzaj, id: string, blokuj = false): Promise<Zakres> {
  if (!UUID.test(id)) throw new UserError('Nie ma czego usunąć.');
  const lock = blokuj ? ' for update' : '';
  let nazwa = '', nr: number | null = null, zlecenieOferty: string | null = null;
  let klienci: string[] = [], zlecenia: string[] = [], oferty: string[] = [];
  if (rodzaj === 'klient') {
    const { rows: [k] } = await db.query(`select name from clients where id = $1 and org_id = $2${lock}`, [id, orgId]);
    if (!k) throw new UserError('Tego klienta już nie ma.');
    nazwa = k.name; klienci = [id];
    zlecenia = ids(await db.query(`select id from orders where client_id = $1 and org_id = $2${lock}`, [id, orgId]));
    oferty = ids(await db.query(`select id from offers where org_id = $2 and (client_id = $1 or order_id = any($3::uuid[]))${lock}`, [id, orgId, zlecenia]));
  } else if (rodzaj === 'zlecenie') {
    const { rows: [z] } = await db.query(`select o.nr, c.name from orders o left join clients c on c.id = o.client_id where o.id = $1 and o.org_id = $2${blokuj ? ' for update of o' : ''}`, [id, orgId]);
    if (!z) throw new UserError('Tego zlecenia już nie ma.');
    nazwa = z.name ?? ''; nr = z.nr; zlecenia = [id];
    oferty = ids(await db.query(`select id from offers where order_id = $1 and org_id = $2${lock}`, [id, orgId]));
  } else if (rodzaj === 'oferta') {
    const { rows: [o] } = await db.query(`select nr, status, order_id, klient->>'imie_nazwisko' as name from offers where id = $1 and org_id = $2${lock}`, [id, orgId]);
    if (!o) throw new UserError('Tej oferty już nie ma.');
    if (!['anulowana', 'odrzucona'].includes(o.status)) throw new UserError('Najpierw anuluj tę ofertę, potem można ją usunąć.');
    nazwa = o.name ?? ''; nr = o.nr; zlecenieOferty = o.order_id; oferty = [id];
  } else throw new UserError('Nie ma czego usunąć.');

  // zadanie podpięte tylko do usuwanej oferty znika z nią; gdy ma też inne zlecenie, zostaje przy nim
  const zad = await db.query(`select id, auto_key is null and done_at is null as liczy from tasks where org_id = $1 and (order_id = any($2::uuid[]) or (order_id is null and offer_id = any($3::uuid[]))
      or split_part(auto_key, ':', 2) = any($4::text[]))`, [orgId, zlecenia, oferty, [...zlecenia, ...oferty]]);
  const zadania = ids(zad);
  // zdjęcia i PDF-y tych rekordów oraz zdjęcia ze szkiców, których nic innego nie używa
  const { rows: pliki } = await db.query(`select f.id, f.path from files f where f.org_id = $1
      and ((f.linked_type = 'zlecenie' and f.linked_id = any($2::uuid[]))
        or (f.linked_type = 'dokumentacja' and f.linked_id in (select id from order_docs where org_id = $1 and order_id = any($2::uuid[])))
        or (f.linked_type = 'task' and f.linked_id = any($4::uuid[]))
        or (f.linked_type is null and f.id in (select unnest(photo_ids) from offers where id = any($3::uuid[]))))
      and not exists (select 1 from offers x where x.org_id = $1 and f.id = any(x.photo_ids) and not (x.id = any($3::uuid[])))`, [orgId, zlecenia, oferty, zadania]);
  const { rows: [opisy] } = await db.query(`select count(*)::int as n from order_docs where org_id = $1 and order_id = any($2::uuid[]) and opis <> ''`, [orgId, zlecenia]);
  const { rows: [przyjete] } = await db.query(`select coalesce(sum((wyliczenie->>'brutto')::numeric), 0)::float as kwota from offers where id = any($1::uuid[]) and status = 'przyjeta'`, [oferty]);
  return { nazwa, nr, klienci, zlecenia, oferty, zadania, pliki, zlecenieOferty, zniknie: {
    zlecenia: rodzaj === 'klient' ? zlecenia.length : 0, oferty: rodzaj === 'oferta' ? 0 : oferty.length,
    pliki: pliki.length, opisy: opisy.n, zadania: zad.rows.filter(x => x.liczy).length, przyjete: przyjete.kwota } };
}

/** Co zniknie, zanim ktoś potwierdzi. */
export const coZniknie = async (orgId: string, rodzaj: Rodzaj, id: string) => (await zakres(pool, orgId, rodzaj, id)).zniknie;

export async function usunNaStale(orgId: string, actor: string, rodzaj: Rodzaj, id: string) {
  const sciezki = await tx(async c => {
    const z = await zakres(c, orgId, rodzaj, id, true), plikIds = z.pliki.map(p => p.id);
    // bot: pytanie do usuwanego szkicu i propozycje dotyczące usuwanych rekordów tracą sens
    await c.query(`delete from telegram_pending where chat_id in (select chat_id from offers where id = any($1::uuid[]) and status = 'szkic')`, [z.oferty]);
    await c.query(`update proposals set status = 'odrzucona', decided_by = $2, decided_at = now() where org_id = $1 and status = 'czeka'
        and (data->>'cel_id' = any($3::text[]) or data->>'nr_zlecenia' in (select nr::text from orders where id = any($4::uuid[]))
          or data->>'nr_oferty' in (select nr::text from offers where id = any($5::uuid[]) and nr is not null))`,
      [orgId, actor, [...z.klienci, ...z.zlecenia, ...z.oferty], z.zlecenia, z.oferty]);
    if (plikIds.length) await c.query(`update proposals set photo_ids = array(select x from unnest(photo_ids) x where not (x = any($2::uuid[]))) where org_id = $1 and photo_ids && $2::uuid[]`, [orgId, plikIds]);
    await c.query(`delete from files where org_id = $1 and id = any($2::uuid[])`, [orgId, plikIds]);
    await c.query(`delete from tasks where org_id = $1 and id = any($2::uuid[])`, [orgId, z.zadania]);
    // bez tego szybka wycena, z której powstała oferta, wróciłaby na listę
    await c.query(`delete from szybkie_wyceny where org_id = $1 and offer_id = any($2::uuid[])`, [orgId, z.oferty]);
    await c.query(`delete from offers where org_id = $1 and id = any($2::uuid[])`, [orgId, z.oferty]);
    await c.query(`delete from orders where org_id = $1 and id = any($2::uuid[])`, [orgId, z.zlecenia]);   // dokumentacja znika kaskadowo
    await c.query(`delete from clients where org_id = $1 and id = any($2::uuid[])`, [orgId, z.klienci]);
    if (z.zlecenieOferty) await c.query(`update orders set updated_at = now() where id = $1`, [z.zlecenieOferty]);
    await audit(c, orgId, actor, { klient: 'Usunięto klienta', zlecenie: 'Usunięto zlecenie', oferta: 'Usunięto ofertę' }[rodzaj], { id: z.zlecenieOferty ?? id, nazwa: z.nazwa, nr: z.nr, ...z.zniknie });
    return z.pliki.map(p => p.path);
  });
  await usunPliki(sciezki);
}

export async function usunSzybka(orgId: string, actor: string, id: string) {
  const { rowCount } = await pool.query(`delete from szybkie_wyceny where id::text = $1 and org_id = $2 and offer_id is null`, [id, orgId]);
  if (!rowCount) throw new UserError('Tej wyceny już nie ma.');
  await audit(pool, orgId, actor, 'Usunięto szybką wycenę', { id });
}
