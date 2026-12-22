import { cookies } from 'next/headers';
import { q } from './db.ts';
import { randomToken, sha256, verifyPassword } from './crypto.ts';

export const COOKIE = 'app_sesja';
const DAYS = 30;

export interface User { id: string; org_id: string; email: string; name: string; role: string; org_name: string }

// Prosta ochrona przed zgadywaniem hasła: 8 prób na 10 minut na adres IP i e-mail.
const tries = new Map<string, number[]>();
export function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  const list = (tries.get(key) ?? []).filter(t => now - t < 10 * 60e3);
  list.push(now);
  tries.set(key, list);
  return list.length > 8;
}

export async function login(email: string, password: string): Promise<boolean> {
  const [u] = await q('select id, password_hash from users where email = lower($1) and konto_id is null', [email.trim()]);
  if (!u || !verifyPassword(password, u.password_hash)) return false;
  const token = randomToken();
  const expires = new Date(Date.now() + DAYS * 864e5);
  await q('insert into sessions (id, user_id, expires_at) values ($1,$2,$3)', [sha256(token), u.id, expires]);
  await q('update users set last_login_at = now() where id = $1', [u.id]);
  await q('delete from sessions where expires_at < now()');
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', expires,
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_INSECURE !== '1',
  });
  return true;
}

export async function logout() {
  const c = await cookies();
  const t = c.get(COOKIE)?.value;
  if (t) await q('delete from sessions where id = $1', [sha256(t)]);
  c.delete(COOKIE);
}

/** Wszystkie firmy, do których ta osoba ma dostęp (przełącznik w nagłówku panelu). */
export async function mojeFirmy(userId: string) {
  return q<{ org_id: string; name: string }>(
    `select u.org_id, coalesce(nullif(s.firm_name, ''), o.name) as name
     from users ja join users u on coalesce(u.konto_id, u.id) = coalesce(ja.konto_id, ja.id)
       join organizations o on o.id = u.org_id left join settings s on s.org_id = o.id
     where ja.id = $1 order by u.konto_id is not null, u.created_at`, [userId]);
}

/** Przełącza bieżącą sesję na wiersz tej samej osoby w innej firmie. Obca firma = brak zmiany. */
export async function przelaczFirme(userId: string, orgId: string): Promise<boolean> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return false;
  const [cel] = await q<{ id: string }>(
    `select u.id from users ja join users u on coalesce(u.konto_id, u.id) = coalesce(ja.konto_id, ja.id)
     where ja.id = $1 and u.org_id = $2`, [userId, orgId]);
  if (!cel) return false;
  await q('update sessions set user_id = $2 where id = $1', [sha256(t), cel.id]);
  await q('update users set last_login_at = now() where id = $1', [cel.id]);
  return true;
}

export async function currentUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const [u] = await q<User>(
    `select u.id, u.org_id, u.email, u.name, u.role, o.name as org_name
     from sessions s join users u on u.id = s.user_id join organizations o on o.id = u.org_id
     where s.id = $1 and s.expires_at > now()`, [sha256(t)]);
  return u ?? null;
}
