import { handle, json } from '@/lib/api.ts';
import { syncAutoTasks } from '@/lib/service.ts';
import { usunStareSzybkie } from '@/lib/szybka.ts';
import { q } from '@/lib/db.ts';

// Raz dziennie (Vercel Cron, Hobby = max 1×/dzień). Vercel wysyła Authorization: Bearer CRON_SECRET.
// Tu: zadania automatyczne z reguł, sprzątanie. Częstsze rzeczy rób „przy okazji” (np. przy odświeżeniu panelu albo w webhooku).
export async function GET(req: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return json({ blad: 'brak dostępu' }, 401);
    let zadania = 0;
    for (const o of await q<{ id: string }>('select id from organizations')) {
      zadania += (await syncAutoTasks(o.id).catch(e => { console.error('Zadania:', e); return { dodane: 0 }; })).dodane;
    }
    await q(`delete from telegram_updates where received_at < now() - interval '7 days'`);
    await q(`delete from sessions where expires_at < now()`);
    await usunStareSzybkie();
    return json({ ok: true, zadania });
  });
}
