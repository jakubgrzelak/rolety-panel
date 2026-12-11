import pg from 'pg';

// SSL: DATABASE_SSL=verify (domyślnie poza localhost; opcjonalnie DATABASE_CA z certyfikatem PEM, np. od Supabase),
// no-verify (szyfrowanie bez sprawdzania certyfikatu) albo off (lokalnie, Docker).
function ssl(): pg.PoolConfig['ssl'] {
  const url = process.env.DATABASE_URL ?? '';
  const mode = process.env.DATABASE_SSL ?? (/@(localhost|127\.0\.0\.1|db)[:/]|host=\//.test(url) || !url.includes('@') ? 'off' : 'verify');
  if (mode === 'off') return undefined;
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  return process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA.replace(/\\n/g, '\n') } : true;
}

// Jedna pula połączeń na proces; w trybie dev przeżywa przeładowania modułów.
const g = globalThis as unknown as { __appPool?: pg.Pool };
export const pool = g.__appPool ??= new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: ssl(),
  max: Number(process.env.DB_POOL || (process.env.VERCEL ? 1 : 5)),
  // Na Vercelu funkcja „usypia” między zapytaniami, a pooler Supabase zamyka bezczynne połączenia.
  // Krótki czas bezczynności + obsługa błędu: zerwane połączenie nie wywraca całego procesu.
  idleTimeoutMillis: process.env.VERCEL ? 5_000 : 30_000,
  connectionTimeoutMillis: 10_000,
});
if (!g.__appPool!.listenerCount('error')) pool.on('error', e => console.error('DB (bezczynne połączenie):', e.message));

const zerwane = (e: unknown) => /Connection terminated|ECONNRESET|EPIPE|Client has encountered a connection error|connection.*(closed|ended)/i.test(String((e as Error)?.message ?? e));

export type Tx = pg.PoolClient;

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  try { return (await pool.query(sql, params)).rows as T[]; }
  catch (e) { if (!zerwane(e)) throw e; return (await pool.query(sql, params)).rows as T[]; }   // jedna ponowna próba na świeżym połączeniu
}

export async function tx<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  let c = await pool.connect();
  try { await c.query('begin'); }
  catch (e) { c.release(true); if (!zerwane(e)) throw e; c = await pool.connect(); await c.query('begin'); }
  let zly = false;
  try {
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    zly = zerwane(e);
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release(zly);
  }
}
