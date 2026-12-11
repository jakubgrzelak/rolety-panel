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
});

export type Tx = pg.PoolClient;

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

export async function tx<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}
