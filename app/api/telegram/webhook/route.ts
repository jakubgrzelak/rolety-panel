export const maxDuration = 120;   // transkrypcja + Claude ze zdjęciem trwają kilka–kilkanaście sekund

import { after } from 'next/server';
import { q } from '@/lib/db.ts';
import { validSecret } from '@/lib/telegram.ts';
import { obsluzUpdate } from '@/lib/asystent.ts';

// Telegram → webhook. Odpowiadamy 200 od razu (Telegram ponawia przy wolnej odpowiedzi), pracę robimy w after().
// Każdy update_id tylko raz (ponowienia i podwójne doręczenia nie tworzą podwójnych propozycji).
export async function POST(req: Request) {
  if (!validSecret(req)) return new Response('brak dostępu', { status: 401 });
  const u = await req.json().catch(() => null);
  if (!u?.update_id) return new Response('ok');
  const nowy = await q('insert into telegram_updates (update_id) values ($1) on conflict do nothing returning update_id', [u.update_id]);
  if (nowy.length) after(() => obsluzUpdate(u).catch(e => console.error('Telegram:', e)));
  return new Response('ok');
}
