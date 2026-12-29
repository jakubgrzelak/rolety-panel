// Operacje na danych firmy. Każda funkcja dostaje orgId i filtruje po nim: dane jednej firmy nigdy nie trafiają do drugiej.
// Wzorzec: walidacja → transakcja → audit() → zwrot. Błąd dla człowieka = UserError (panel pokaże treść).
import { pool, q, tx, type Tx } from './db.ts';
import { hashPassword, randomToken, sha256 } from './crypto.ts';
import { randomInt } from 'node:crypto';
import { dzis } from './czas.ts';
import type { Gwarancja } from './wycena.ts';

type Db = Tx | typeof pool;

export class UserError extends Error {}

export async function audit(db: Db, orgId: string, actor: string, action: string, details?: unknown) {
  await db.query('insert into audit_log (org_id, actor, action, details) values ($1,$2,$3,$4)',
    [orgId, actor, action, details === undefined ? null : JSON.stringify(details)]);
}


// ---------- firma i użytkownicy ----------
export async function createOrganization(name: string, opts: { firm_name?: string; address?: string } = {}): Promise<string> {
  return tx(async c => {
    const { rows: [o] } = await c.query('insert into organizations (name) values ($1) returning id', [name]);
    await c.query('insert into settings (org_id, firm_name, address) values ($1,$2,$3)', [o.id, opts.firm_name ?? name, opts.address ?? '']);
    await audit(c, o.id, 'system', 'Utworzono firmę', { name });
    return o.id as string;
  });
}

export async function createUser(orgId: string, email: string, password: string, role: Role = 'wlasciciel', name = '') {
  if (password.length < 10) throw new UserError('Hasło musi mieć co najmniej 10 znaków.');
  const [u] = await q('insert into users (org_id, email, name, password_hash, role) values ($1, lower($2), $3, $4, $5) returning id',
    [orgId, email.trim(), name, hashPassword(password), role]);
  await audit(pool, orgId, 'system', 'Dodano użytkownika', { email, role });
  return u.id as string;
}

/** Jednorazowy link do ustawienia hasła (ważny `days` dni). Zwraca token; w bazie zostaje tylko jego skrót. */
export async function createPasswordLink(email: string, days = 7) {
  const [u] = await q<{ id: string; org_id: string }>('select id, org_id from users where email = lower($1) and konto_id is null', [email.trim()]);
  if (!u) throw new UserError('Nie ma takiego użytkownika.');
  const token = randomToken(24);
  // stare nieużyte linki znikają (used_at znaczy tylko „hasło ustawione z linku”)
  await q('delete from password_links where user_id = $1 and used_at is null', [u.id]);
  await q('insert into password_links (token_hash, user_id, expires_at) values ($1, $2, $3)',
    [sha256('pw:' + token), u.id, new Date(Date.now() + days * 864e5)]);
  await audit(pool, u.org_id, 'system', 'Link do ustawienia hasła', { email, days });
  return token;
}

export async function usePasswordLink(token: string, password: string) {
  if (password.length < 10) throw new UserError('Hasło musi mieć co najmniej 10 znaków.');
  return tx(async c => {
    const { rows: [l] } = await c.query(
      `select l.token_hash, u.id, u.org_id, u.email from password_links l join users u on u.id = l.user_id
       where l.token_hash = $1 and l.used_at is null and l.expires_at > now() for update of l`, [sha256('pw:' + String(token ?? ''))]);
    if (!l) throw new UserError('Link jest nieważny albo już użyty. Poproś o nowy.');
    await c.query('update users set password_hash = $2 where id = $1', [l.id, hashPassword(password)]);
    await c.query('update password_links set used_at = now() where token_hash = $1', [l.token_hash]);
    await c.query('delete from sessions where user_id in (select id from users where id = $1 or konto_id = $1)', [l.id]);   // także sesje przełączone na inną firmę
    await audit(c, l.org_id, l.email, 'Ustawiono hasło z linku', {});
    return { email: l.email as string };
  });
}

// ---------- zespół (zakładka „Zespół”, tylko właściciel) ----------
export type Role = 'wlasciciel' | 'biuro' | 'zaklad' | 'monter';
export const ROLES: Role[] = ['wlasciciel', 'biuro', 'zaklad', 'monter'];
/** Zakład i monter: tylko „Dziś” i zlecenia, bez cen, klientów do edycji i bota. */
export const ograniczona = (role: string) => role === 'zaklad' || role === 'monter';

/** Lista osób do wyboru (kto jedzie na pomiar / montaż); widzą ją wszyscy w firmie. */
export async function listLudzie(orgId: string) {
  return q<{ id: string; name: string; role: Role }>(`select id, coalesce(nullif(name, ''), email) as name, role from users where org_id = $1 order by role = 'wlasciciel' desc, name`, [orgId]);
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function listTeam(orgId: string) {
  return q(`select u.id, u.email, u.name, u.role, u.created_at, u.konto_id is not null as z_innej_firmy,
                   coalesce(u.last_login_at, (select max(s.created_at) from sessions s where s.user_id = u.id)) as last_login,
                   (select max(l.expires_at) from password_links l where l.user_id = u.id and l.used_at is null and l.expires_at > now()) as link_valid_to,
                   exists (select 1 from password_links l where l.user_id = u.id) as had_link,
                   exists (select 1 from password_links l where l.user_id = u.id and l.used_at is not null) as link_used
            from users u where u.org_id = $1 order by u.role = 'wlasciciel' desc, u.created_at`, [orgId]);
}

async function teamMember(c: { query: typeof pool.query }, orgId: string, id: string) {
  const { rows: [m] } = await c.query('select id, email, role, konto_id from users where id = $1 and org_id = $2 for update', [id, orgId]);
  if (!m) throw new UserError('Nie ma takiej osoby w tej firmie.');
  return m as { id: string; email: string; role: Role; konto_id: string | null };
}
async function ownersLeft(c: { query: typeof pool.query }, orgId: string, without: string) {
  const { rows: [r] } = await c.query(`select count(*)::int n from users where org_id = $1 and role = 'wlasciciel' and id <> $2`, [orgId, without]);
  return r.n as number;
}
async function newLink(c: { query: typeof pool.query }, userId: string, days = 7) {
  const token = randomToken(24);
  await c.query('delete from password_links where user_id = $1 and used_at is null', [userId]);
  await c.query('insert into password_links (token_hash, user_id, expires_at) values ($1, $2, $3)', [sha256('pw:' + token), userId, new Date(Date.now() + days * 864e5)]);
  return token;
}

/** Nowa osoba w firmie: losowe hasło (nikt go nie zna) i jednorazowy link do ustawienia własnego. */
export async function addMember(orgId: string, actor: string, d: { email?: string; name?: string; role?: string }) {
  const email = String(d.email ?? '').trim().toLowerCase(), name = String(d.name ?? '').trim().slice(0, 100);
  const role = (ROLES.includes(d.role as Role) ? d.role : 'biuro') as Role;
  if (!EMAIL.test(email)) throw new UserError('Wpisz poprawny adres e-mail.');
  if (!name) throw new UserError('Wpisz imię tej osoby.');
  return tx(async c => {
    const { rowCount } = await c.query('select 1 from users where email = $1', [email]);
    if (rowCount) throw new UserError('Ten adres e-mail ma już konto. Użyj innego adresu.');
    const { rows: [u] } = await c.query('insert into users (org_id, email, name, password_hash, role) values ($1,$2,$3,$4,$5) returning id',
      [orgId, email, name, hashPassword(randomToken(24)), role]);
    const token = await newLink(c, u.id);
    await audit(c, orgId, actor, 'Dodano osobę do zespołu', { email, name, role });
    return { id: u.id as string, token };
  });
}

export async function setMemberRole(orgId: string, actor: string, actorId: string, id: string, role: string) {
  if (!ROLES.includes(role as Role)) throw new UserError('Zła rola.');
  await tx(async c => {
    const m = await teamMember(c, orgId, id);
    if (m.role === role) return;
    if (id === actorId) throw new UserError('Nie możesz zmienić własnej roli.');
    if (m.role === 'wlasciciel' && !(await ownersLeft(c, orgId, id))) throw new UserError('Firma musi mieć co najmniej jednego właściciela.');
    await c.query('update users set role = $3 where id = $1 and org_id = $2', [id, orgId, role]);
    await audit(c, orgId, actor, 'Zmieniono rolę', { email: m.email, role });
  });
}

/** Nowy link (np. zapomniane hasło): stary link przestaje działać, osoba jest wylogowana ze wszystkich urządzeń. */
export async function newMemberLink(orgId: string, actor: string, id: string) {
  return tx(async c => {
    const m = await teamMember(c, orgId, id);
    if (m.konto_id) throw new UserError('Ta osoba loguje się kontem z innej firmy i sama zmienia tam hasło.');
    const token = await newLink(c, id);
    await c.query('delete from sessions where user_id in (select id from users where id = $1 or konto_id = $1)', [id]);
    await audit(c, orgId, actor, 'Nowy link do ustawienia hasła', { email: m.email });
    return { token };
  });
}

export async function removeMember(orgId: string, actor: string, actorId: string, id: string) {
  await tx(async c => {
    const m = await teamMember(c, orgId, id);
    if (id === actorId) throw new UserError('Nie możesz usunąć własnego konta.');
    if (m.role === 'wlasciciel' && !(await ownersLeft(c, orgId, id))) throw new UserError('Firma musi mieć co najmniej jednego właściciela.');
    await c.query('delete from users where id = $1 and org_id = $2', [id, orgId]);   // sesje i linki znikają kaskadowo
    await audit(c, orgId, actor, 'Usunięto dostęp', { email: m.email });
  });
}


// ---------- ustawienia ----------
export interface Settings { firm_name: string; address: string; phone: string; test_mode: boolean; ai_enabled: boolean; vat_pct: number; oferta_wazna_dni: number; oferta_stopka: string; gwarancje: Gwarancja[]; narzedzia_test: boolean }
export async function getSettings(db: Db, orgId: string): Promise<Settings> {
  const { rows: [s] } = await db.query('select firm_name, address, phone, test_mode, ai_enabled, vat_pct::float, oferta_wazna_dni, oferta_stopka, gwarancje, narzedzia_test from settings where org_id = $1', [orgId]);
  return s;
}
function czyscGwarancje(lista: unknown): Gwarancja[] {
  const g = (Array.isArray(lista) ? lista : []).map(x => ({ nazwa: String(x?.nazwa ?? '').trim().slice(0, 60), lata: Number(x?.lata) || 0, kiedy: ['naped', 'montaz'].includes(x?.kiedy) ? x.kiedy : 'zawsze' }))
    .filter(x => x.nazwa || x.lata);
  if (g.length > 6) throw new UserError('Najwyżej 6 gwarancji.');
  for (const x of g) {
    if (!x.nazwa) throw new UserError('Wpisz, na co jest gwarancja.');
    if (!Number.isInteger(x.lata) || x.lata < 1 || x.lata > 50) throw new UserError(`Gwarancja „${x.nazwa}”: podaj liczbę lat (od 1 do 50).`);
  }
  return g;
}
export async function saveSettings(orgId: string, actor: string, p: Partial<Settings>, db: Db = pool) {
  const s = await getSettings(db, orgId);
  const n: Settings = {
    firm_name: String(p.firm_name ?? s.firm_name).trim().slice(0, 120),
    address: String(p.address ?? s.address).trim().slice(0, 200),
    phone: String(p.phone ?? s.phone).trim().slice(0, 40),
    test_mode: p.test_mode ?? s.test_mode,
    ai_enabled: p.ai_enabled ?? s.ai_enabled,
    vat_pct: [0, 5, 8, 23].includes(Number(p.vat_pct ?? s.vat_pct)) ? Number(p.vat_pct ?? s.vat_pct) : s.vat_pct,
    oferta_wazna_dni: Math.min(90, Math.max(1, Math.round(Number(p.oferta_wazna_dni ?? s.oferta_wazna_dni)) || 14)),
    oferta_stopka: String(p.oferta_stopka ?? s.oferta_stopka).slice(0, 1000),
    gwarancje: p.gwarancje === undefined ? s.gwarancje : czyscGwarancje(p.gwarancje),
    narzedzia_test: s.narzedzia_test,   // tylko w bazie, nie z panelu
  };
  await db.query('update settings set firm_name=$2, address=$3, test_mode=$4, ai_enabled=$5, phone=$6, vat_pct=$7, oferta_wazna_dni=$8, oferta_stopka=$9, gwarancje=$10 where org_id=$1',
    [orgId, n.firm_name, n.address, n.test_mode, n.ai_enabled, n.phone, n.vat_pct, n.oferta_wazna_dni, n.oferta_stopka, JSON.stringify(n.gwarancje)]);
  await audit(db, orgId, actor, 'Zmieniono ustawienia', n);
}

// ---------- zadania ----------
export interface TaskInput { id?: string; title?: string; note?: string; day?: string; starts_at?: string | null; duration_min?: number | null; assignee_id?: string | null; order_id?: string | null; offer_id?: string | null; pilne?: boolean; assignee_role?: string | null }
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Zadania na listę: zaległe niezrobione + dzisiejsze + 7 dni. `dla` = tylko zadania tej osoby i jej działu (zakład, monter). */
export async function listTasks(orgId: string, day = dzis(), dla?: { id: string; role: string }) {
  // zrobione z dziś zostają (przekreślone) do końca dnia; pilne na górze dnia
  return q(`select t.*, to_char(t.day, 'YYYY-MM-DD') as day, coalesce(nullif(u.name, ''), u.email) as assignee_name,
                   (select coalesce(nullif(d.name, ''), d.email) from users d where d.org_id = t.org_id and d.email = t.done_by) as done_name, ${POWIAZANIA_SEL}
            from tasks t left join users u on u.id = t.assignee_id ${POWIAZANIA_JOIN}
            where t.org_id = $1 and t.dismissed_at is null ${dla ? 'and (t.assignee_id = $3 or t.assignee_role = $4)' : ''}
              and ((t.day between $2::date and $2::date + 7) or (t.day < $2 and t.done_at is null))
              and not (t.day > $2 and t.done_at is not null)
            order by t.day, t.done_at is not null, t.pilne desc, t.starts_at nulls last, t.created_at`, dla ? [orgId, day, dla.id, dla.role] : [orgId, day]);
}
/** Zakładka „Zadania”: wszystkie otwarte (bez limitu dni) + zrobione w ostatnich 14 dniach. */
export async function listTasksWszystkie(orgId: string) {
  return q(`select t.*, to_char(t.day, 'YYYY-MM-DD') as day, coalesce(nullif(u.name, ''), u.email) as assignee_name,
                   (select coalesce(nullif(d.name, ''), d.email) from users d where d.org_id = t.org_id and d.email = t.done_by) as done_name, ${POWIAZANIA_SEL}
            from tasks t left join users u on u.id = t.assignee_id ${POWIAZANIA_JOIN}
            where t.org_id = $1 and t.dismissed_at is null and (t.done_at is null or t.done_at > now() - interval '14 days')
            order by t.done_at is not null, t.day, t.pilne desc, t.starts_at nulls last, t.created_at limit 500`, [orgId]);
}
/** Czy zadanie jest dla tej osoby albo jej działu (zakład / monter odhaczają tylko swoje). */
export async function czyMojeZadanie(orgId: string, id: string, userId: string, role: string) {
  return (await q(`select 1 from tasks where id = $1 and org_id = $2 and (assignee_id = $3 or assignee_role = $4)`, [id, orgId, userId, role])).length > 0;
}

// zlecenie / oferta, której dotyczy zadanie (numer i klient do etykiety z linkiem)
const POWIAZANIA_SEL = `zo.nr as zl_nr, coalesce(zc.name, '') as zl_klient, fo.nr as of_nr, fo.status as of_status, coalesce(fo.klient->>'imie_nazwisko', '') as of_klient`;
const POWIAZANIA_JOIN = `left join orders zo on zo.id = t.order_id left join clients zc on zc.id = zo.client_id left join offers fo on fo.id = t.offer_id`;

/** Zadania jednego zlecenia albo oferty (karta): otwarte i zrobione w ostatnich 14 dniach. */
export async function zadaniaDla(orgId: string, d: { order_id?: string; offer_id?: string }) {
  // zlecenie widzi też zadania swoich ofert, a oferta zadania swojego zlecenia
  const warunek = d.order_id
    ? `(t.order_id = $2 or t.offer_id in (select id from offers where org_id = $1 and order_id = $2))`
    : `(t.offer_id = $2 or t.order_id = (select order_id from offers where org_id = $1 and id = $2))`;
  const id = d.order_id ?? d.offer_id;
  if (!id) throw new UserError('Brak zlecenia lub oferty.');
  return q(`select t.*, to_char(t.day, 'YYYY-MM-DD') as day, coalesce(nullif(u.name, ''), u.email) as assignee_name,
                   (select coalesce(nullif(d.name, ''), d.email) from users d where d.org_id = t.org_id and d.email = t.done_by) as done_name
            from tasks t left join users u on u.id = t.assignee_id
            where t.org_id = $1 and ${warunek} and t.dismissed_at is null and (t.done_at is null or t.done_at > now() - interval '14 days')
            order by t.done_at is not null, t.day, t.pilne desc, t.starts_at nulls last, t.created_at`, [orgId, id]);
}

// zadanie albo dla osoby, albo dla całego działu
const rolaZadania = (d: TaskInput) => !d.assignee_id && d.assignee_role && (ROLES as string[]).includes(d.assignee_role) ? d.assignee_role : null;
export async function saveTask(orgId: string, actor: string, d: TaskInput, source: 'panel' | 'telegram' | 'ai' = 'panel', db: Db = pool) {
  const title = String(d.title ?? '').trim().slice(0, 200);
  if (!title) throw new UserError('Wpisz, co trzeba zrobić.');
  const day = d.day && DAY.test(d.day) ? d.day : dzis();
  const startsAt = d.starts_at ? new Date(d.starts_at) : null;
  if (startsAt && isNaN(+startsAt)) throw new UserError('Zła godzina.');
  if (d.id) {
    const { rowCount } = await db.query(`update tasks set title=$3, note=$4, day=$5, starts_at=$6, duration_min=$7,
                                           assignee_id=(select id from users where id = $8 and org_id = $2), pilne=coalesce($9, pilne), assignee_role=$10, updated_at=now()
                                         where id=$1 and org_id=$2`, [d.id, orgId, title, String(d.note ?? ''), day, startsAt, d.duration_min ?? null, d.assignee_id || null, d.pilne ?? null, rolaZadania(d)]);
    // powiązania zmieniamy tylko, gdy podane (tylko zlecenie/oferta z tej samej firmy)
    if (d.order_id !== undefined) await db.query(`update tasks set order_id = (select id from orders where id = $3 and org_id = $2) where id = $1 and org_id = $2`, [d.id, orgId, d.order_id || null]);
    if (d.offer_id !== undefined) await db.query(`update tasks set offer_id = (select id from offers where id = $3 and org_id = $2) where id = $1 and org_id = $2`, [d.id, orgId, d.offer_id || null]);
    if (!rowCount) throw new UserError('Nie ma takiego zadania.');
    await audit(db, orgId, actor, 'Zmieniono zadanie', { id: d.id, title });
    return d.id;
  }
  const { rows: [t] } = await db.query(`insert into tasks (org_id, title, note, day, starts_at, duration_min, assignee_id, source, created_by, order_id, offer_id, pilne, assignee_role)
                                        values ($1,$2,$3,$4,$5,$6,(select id from users where id = $7 and org_id = $1),$8,$9,
                                          (select id from orders where id = $10 and org_id = $1), (select id from offers where id = $11 and org_id = $1), $12, $13) returning id, order_id, offer_id, assignee_id`,
    [orgId, title, String(d.note ?? ''), day, startsAt, d.duration_min ?? null, d.assignee_id || null, source, actor, d.order_id || null, d.offer_id || null, !!d.pilne, rolaZadania(d)]);
  await audit(db, orgId, actor, 'Dodano zadanie', { id: t.id, title, source, ...(t.order_id ? { order_id: t.order_id } : {}), ...(t.offer_id ? { offer_id: t.offer_id } : {}),
    ...(t.assignee_id ? { assignee_id: t.assignee_id } : {}), ...(rolaZadania(d) ? { dla_dzialu: rolaZadania(d) } : {}), ...(d.pilne ? { pilne: true } : {}) });
  return t.id as string;
}

export async function setTaskDone(orgId: string, actor: string, id: string, done: boolean, db: Db = pool) {
  await db.query('update tasks set done_at = $3, done_by = $4, updated_at = now() where id = $1 and org_id = $2', [id, orgId, done ? new Date() : null, done ? actor : null]);
  await audit(db, orgId, actor, done ? 'Zadanie zrobione' : 'Zadanie cofnięte', { id });
}
export async function deleteTask(orgId: string, actor: string, id: string, db: Db = pool) {
  // zadanie automatyczne tylko ukrywamy, żeby reguła nie utworzyła go od nowa
  await db.query(`update tasks set dismissed_at = now() where id = $1 and org_id = $2 and auto_key is not null`, [id, orgId]);
  await db.query(`delete from tasks where id = $1 and org_id = $2 and auto_key is null`, [id, orgId]);
  await audit(db, orgId, actor, 'Usunięto zadanie', { id });
}

/** Zadania automatyczne z reguł. Reguła zwraca listę {key, title, note}; czego już nie zwraca, to się samo odhacza.
 *  Wzorzec z CRM wizyt: reguły tanie i pewne, AI najwyżej dorzuca kilka konkretnych. Reguły dopisz pod domenę. */
export interface AutoTask { key: string; title: string; note: string }
// z klucza reguły wiadomo, czego dotyczy zadanie: „umow-montaz:<id zlecenia>”, „oferta-bez-odp:<id oferty>”
const KLUCZ_OFERTY = ['oferta-bez-odp', 'szkic'];
const powiazanie = (key: string) => { const [rodzaj, id] = key.split(':'); return KLUCZ_OFERTY.includes(rodzaj) ? [null, id] : [id ?? null, null]; };
export async function autoTaskRules(orgId: string): Promise<AutoTask[]> {
  const { regulyRolety } = await import('./rolety.ts');   // oferty bez odpowiedzi, szkice, pomiar bez wyceny
  return regulyRolety(orgId);
}
export async function syncAutoTasks(orgId: string) {
  const want = await autoTaskRules(orgId);
  const today = dzis();
  return tx(async c => {
    for (const t of want) {
      const [zl, of] = powiazanie(t.key);
      await c.query(`insert into tasks (org_id, title, note, day, auto_key, source, created_by, order_id, offer_id) values ($1,$2,$3,$4,$5,'regula','system',
                       (select id from orders where id::text = $6 and org_id = $1), (select id from offers where id::text = $7 and org_id = $1))
                     on conflict (org_id, auto_key) where auto_key is not null do update set title = excluded.title, note = excluded.note,
                       order_id = excluded.order_id, offer_id = excluded.offer_id`,
        [orgId, t.title, t.note, today, t.key, zl, of]);
    }
    const { rowCount } = await c.query(`update tasks set done_at = now(), done_by = 'system' where org_id = $1 and auto_key is not null
                                        and done_at is null and not (auto_key = any($2::text[]))`, [orgId, want.map(t => t.key)]);
    return { dodane: want.length, zamkniete: rowCount ?? 0 };
  });
}

// ---------- zgłoszenia (dzwoneczek) ----------
export async function raiseAlert(db: Db, orgId: string, kind: string, key: string, title: string, info: Record<string, unknown> = {}) {
  await db.query(`insert into alerts (org_id, kind, key, title, info) values ($1,$2,$3,$4,$5) on conflict (org_id, key) do nothing`,
    [orgId, kind, key, title, JSON.stringify(info)]);
}
export async function listAlerts(orgId: string) {
  return q(`select id, kind, title, info, created_at, seen_at, seen_by from alerts where org_id = $1
            and (seen_at is null or created_at > now() - interval '3 days') order by created_at desc limit 50`, [orgId]);
}
export async function seeAlerts(orgId: string, actor: string, id?: unknown) {
  const { rowCount } = id
    ? await pool.query('update alerts set seen_at = now(), seen_by = $3 where org_id = $1 and id = $2 and seen_at is null', [orgId, Number(id), actor])
    : await pool.query('update alerts set seen_at = now(), seen_by = $2 where org_id = $1 and seen_at is null', [orgId, actor]);
  return { widziane: rowCount ?? 0 };
}

// ---------- Telegram: parowanie czatu z kontem ----------
/** 6 cyfr ważnych 10 minut. Szef wysyła botowi „/start 123456” (albo same cyfry) i czat jest połączony z jego kontem. */
export async function createTelegramCode(orgId: string, userId: string, actor: string) {
  const code = String(randomInt(100000, 1000000));
  await q('delete from telegram_pair_codes where user_id = $1 and used_at is null', [userId]);
  await q('insert into telegram_pair_codes (code_hash, org_id, user_id, expires_at) values ($1,$2,$3,$4)',
    [sha256('tg:' + code), orgId, userId, new Date(Date.now() + 10 * 60e3)]);
  await audit(pool, orgId, actor, 'Kod parowania Telegram', {});
  return { code, wazny_do: new Date(Date.now() + 10 * 60e3) };
}
export async function redeemTelegramCode(code: string, chatId: number, tgName: string) {
  return tx(async c => {
    const { rows: [p] } = await c.query(`select code_hash, org_id, user_id from telegram_pair_codes
                                         where code_hash = $1 and used_at is null and expires_at > now() for update`, [sha256('tg:' + code)]);
    if (!p) return null;
    await c.query('update telegram_pair_codes set used_at = now() where code_hash = $1', [p.code_hash]);
    await c.query(`insert into telegram_chats (chat_id, org_id, user_id, tg_name) values ($1,$2,$3,$4)
                   on conflict (chat_id) do update set org_id = excluded.org_id, user_id = excluded.user_id, tg_name = excluded.tg_name`,
      [chatId, p.org_id, p.user_id, tgName]);
    await audit(c, p.org_id, 'telegram:' + tgName, 'Połączono czat Telegram', { chatId });
    return { org_id: p.org_id as string, user_id: p.user_id as string };
  });
}
export interface ChatCtx { chat_id: number; org_id: string; user_id: string; tg_name: string; email: string; name: string; role: Role }
export async function chatContext(chatId: number): Promise<ChatCtx | null> {
  const [c] = await q<ChatCtx>(`select t.chat_id, t.org_id, t.user_id, t.tg_name, u.email, u.name, u.role
                                from telegram_chats t join users u on u.id = t.user_id where t.chat_id = $1`, [chatId]);
  return c ?? null;
}
// wszystkie wiersze tej samej osoby ($2) we wszystkich jej firmach
const KONTA = `select u.id from users ja join users u on coalesce(u.konto_id, u.id) = coalesce(ja.konto_id, ja.id) where ja.id = $2`;
/** Firma, do której pisze teraz Telegram tej osoby, jeśli to inna firma niż bieżąca (null = tu albo niepołączony). */
export async function telegramGdzieIndziej(orgId: string, userId: string): Promise<string | null> {
  const [t] = await q<{ name: string }>(
    `select coalesce(nullif(s.firm_name, ''), o.name) as name from telegram_chats t join organizations o on o.id = t.org_id left join settings s on s.org_id = o.id
     where t.org_id <> $1 and (t.user_id in (${KONTA}) or t.wraca_do in (${KONTA})) limit 1`, [orgId, userId]);
  return t?.name ?? null;
}
/** Przenosi połączony Telegram tej osoby do bieżącej firmy. Otwarty szkic zostaje w panelu poprzedniej firmy. */
export async function telegramTutaj(orgId: string, userId: string, actor: string) {
  await tx(async c => {
    const { rows } = await c.query(`update telegram_chats t set org_id = $1, user_id = $2, wraca_do = null
                                    where t.org_id <> $1 and (t.user_id in (${KONTA}) or t.wraca_do in (${KONTA})) returning chat_id`, [orgId, userId]);
    if (!rows.length) throw new UserError('Najpierw połącz swój Telegram.');
    const czaty = rows.map(r => r.chat_id);
    await c.query(`delete from telegram_pending where chat_id = any($1::bigint[])`, [czaty]);
    await c.query(`update offers set chat_id = null where status = 'szkic' and chat_id = any($1::bigint[])`, [czaty]);
    await audit(c, orgId, actor, 'Telegram przeniesiony do tej firmy', {});
  });
}
export async function listTelegramChats(orgId: string) {
  return q(`select t.chat_id::text, t.tg_name, t.created_at, u.name, u.email from telegram_chats t join users u on u.id = t.user_id
            where t.org_id = $1 order by t.created_at`, [orgId]);
}
export async function unlinkTelegram(orgId: string, actor: string, chatId: string) {
  await q('delete from telegram_chats where org_id = $1 and chat_id = $2', [orgId, chatId]);
  await audit(pool, orgId, actor, 'Odłączono czat Telegram', { chatId });
}

// ---------- propozycje akcji (z Telegrama) ----------
export async function listProposals(orgId: string, all = false) {
  return q(`select p.id, p.input_kind, p.input_text, p.photo_ids, p.action, p.data, p.summary, p.status, p.error, p.result,
                   p.decided_by, p.decided_at, p.created_at, u.name as author
            from proposals p left join users u on u.id = p.user_id
            where p.org_id = $1 and ${all ? `p.created_at > now() - interval '14 days'` : `p.status = 'czeka'`}
            order by p.created_at desc limit 100`, [orgId]);
}

// ---------- panel: jedna paczka danych na odświeżenie ----------
// Zadania automatyczne „przy okazji” odświeżenia panelu (Vercel Hobby: cron tylko raz dziennie), najwyżej co 10 min na firmę.
const g = globalThis as unknown as { __autoSync?: Map<string, number> };
const lastSync = (g.__autoSync ??= new Map());

export async function dashboard(orgId: string, role: string, userId?: string) {
  if ((lastSync.get(orgId) ?? 0) < Date.now() - 10 * 60e3) {
    lastSync.set(orgId, Date.now());
    await syncAutoTasks(orgId).catch(e => console.error('Zadania auto:', e));
  }
  const r = await import('./rolety.ts');
  if (ograniczona(role)) {
    // zakład i monter: bez cen, ofert, klientów i propozycji z bota
    const [settings, zlecenia, ludzie, tasks] = await Promise.all([getSettings(pool, orgId), r.listZlecenia(orgId, false), listLudzie(orgId), userId ? listTasks(orgId, dzis(), { id: userId, role }) : []]);
    return { settings, tasks, proposals: [], alerts: [], oferty: [], szybkie: [], zlecenia, klienci: [], ludzie, owner: false };
  }
  const [settings, tasks, proposals, alerts, oferty, zlecenia, klienci, ludzie, szybkie] = await Promise.all([
    getSettings(pool, orgId), listTasks(orgId), listProposals(orgId, true), listAlerts(orgId), r.listOferty(orgId), r.listZlecenia(orgId), r.listKlienci(orgId), listLudzie(orgId),
    (await import('./szybka.ts')).listSzybkie(orgId),
  ]);
  return { settings, tasks, proposals, alerts, oferty, szybkie: szybkie.map(({ id, opis, brutto, wyceniona_at, zniknie_at }) => ({ id, opis, brutto, wyceniona_at, zniknie_at })), zlecenia, klienci, ludzie, owner: role === 'wlasciciel' };
}
