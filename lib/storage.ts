// Zdjęcia w Supabase Storage przez REST (bez @supabase/supabase-js). Bucket prywatny; podgląd przez podpisany link ważny godzinę.
// Klucz service_role tylko na serwerze. Ścieżka: <org_id>/<rrrr-mm>/<uuid>.<roz>
import { randomUUID } from 'node:crypto';
import { q } from './db.ts';
import { zmniejsz } from './zdjecia.ts';

const cfg = () => {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Brak SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  return { url: url.replace(/\/$/, ''), key, bucket: process.env.SUPABASE_BUCKET || 'zdjecia' };
};
export const storageDostepny = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** Zapis zdjęcia (najpierw zmniejszone do ~0,5 MB). Zwraca też zapisany plik, żeby dalej (AI) szła już mniejsza wersja. */
export async function upload(orgId: string, oryginal: Buffer, mimeOryg: string, meta: { createdBy: string; tgFileId?: string; mediaGroup?: string | null; source?: string; nazwa?: string; podpis?: string }) {
  const { url, key, bucket } = cfg();
  const { buf, mime } = mimeOryg.startsWith('image/') ? await zmniejsz(oryginal, mimeOryg) : { buf: oryginal, mime: mimeOryg };
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'application/pdf' ? 'pdf' : 'jpg';
  const path = `${orgId}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${ext}`;
  const r = await fetch(`${url}/storage/v1/object/${bucket}/${enc(path)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': mime, 'x-upsert': 'false' },
    body: new Uint8Array(buf),
  });
  if (!r.ok) throw new Error(`Storage upload: ${r.status} ${await r.text().catch(() => '')}`);
  const [f] = await q<{ id: string }>(`insert into files (org_id, path, mime, bytes, tg_file_id, media_group, created_by, source, nazwa, podpis)
                                       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [orgId, path, mime, buf.length, meta.tgFileId ?? null, meta.mediaGroup ?? null, meta.createdBy, meta.source ?? 'telegram', (meta.nazwa ?? '').slice(0, 200), meta.podpis ?? '']);
  return { id: f.id, path, buf, mime };
}

/** Podpisane linki do podglądu w panelu (tylko pliki tej firmy). */
export async function signedUrls(orgId: string, ids: string[], expiresIn = 3600): Promise<Record<string, string>> {
  if (!ids.length || !storageDostepny()) return {};
  const rows = await q<{ id: string; path: string }>('select id, path from files where org_id = $1 and id = any($2::uuid[])', [orgId, ids]);
  if (!rows.length) return {};
  const { url, key, bucket } = cfg();
  // podgląd zdjęć nie może wywrócić całego panelu: przy awarii Storage panel działa, tylko bez miniatur
  const r = await fetch(`${url}/storage/v1/object/sign/${bucket}`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn, paths: rows.map(x => x.path) }),
  }).catch(e => { console.error('Storage sign:', e instanceof Error ? e.message : e); return null; });
  if (!r) return {};
  if (!r.ok) { console.error('Storage sign:', r.status); return {}; }
  const list = await r.json() as { path: string; signedURL: string | null }[];
  const byPath = new Map(list.map(x => [x.path, x.signedURL]));
  return Object.fromEntries(rows.flatMap(x => {
    const s = byPath.get(x.path);
    return s ? [[x.id, `${url}/storage/v1${s}`]] : [];
  }));
}

export async function readFile(orgId: string, id: string): Promise<{ buf: Buffer; mime: string } | null> {
  const [f] = await q<{ path: string; mime: string }>('select path, mime from files where org_id = $1 and id = $2', [orgId, id]);
  if (!f) return null;
  const { url, key, bucket } = cfg();
  const r = await fetch(`${url}/storage/v1/object/${bucket}/${enc(f.path)}`, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
  return r.ok ? { buf: Buffer.from(await r.arrayBuffer()), mime: f.mime } : null;
}

/** Usuwa pliki z bucketu (wiersze w files kasuje wywołujący). Błąd tylko w logach: dane w bazie są już spójne. */
export async function usunPliki(paths: string[]) {
  if (!paths.length || !storageDostepny()) return;
  const { url, key, bucket } = cfg();
  const r = await fetch(`${url}/storage/v1/object/${bucket}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }),
  }).catch(() => null);
  if (!r?.ok) console.error('Storage delete:', r?.status ?? 'brak połączenia', paths);
}
