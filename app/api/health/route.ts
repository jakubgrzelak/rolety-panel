import { q } from '@/lib/db.ts';

export async function GET() {
  try {
    await q('select 1');
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
