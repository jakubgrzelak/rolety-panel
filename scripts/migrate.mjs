// Uruchamia brakujące migracje z folderu migrations/ (po kolei, każda w transakcji).
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'migrations');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
const done = new Set((await client.query('select name from schema_migrations')).rows.map(r => r.name));
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  if (done.has(file)) continue;
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  try {
    await client.query('begin');
    await client.query(sql);
    await client.query('insert into schema_migrations (name) values ($1)', [file]);
    await client.query('commit');
    console.log('Migracja:', file);
  } catch (e) {
    await client.query('rollback');
    console.error('Błąd migracji', file, e.message);
    process.exit(1);
  }
}
await client.end();
