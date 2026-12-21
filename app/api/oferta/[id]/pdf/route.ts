import { currentUser } from '@/lib/auth.ts';
import { handle, json } from '@/lib/api.ts';
import { pobierzOferte, przelicz } from '@/lib/rolety.ts';
import { getSettings, ograniczona } from '@/lib/service.ts';
import { pool } from '@/lib/db.ts';
import { numerOferty, ofertaPdf } from '@/lib/oferta-pdf.ts';

// PDF oferty do pobrania z panelu (tylko zalogowany, tylko jego firma). Szkic też, z dopiskiem „szkic” w numerze.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const u = await currentUser();
    if (!u) return json({ blad: 'Zaloguj się.' }, 401);
    if (ograniczona(u.role)) return json({ blad: 'Brak uprawnień.' }, 403);
    const { id } = await ctx.params;
    const o = await pobierzOferte(u.org_id, id);
    if (!o) return json({ blad: 'Nie ma takiej oferty.' }, 404);
    // zatwierdzona oferta ma kwoty z chwili zatwierdzenia: późniejsza zmiana cennika nie może ich zmienić
    const w = o.status === 'szkic' ? await przelicz(pool, u.org_id, o) : o.wyliczenie;
    const pdf = await ofertaPdf(o, w, await getSettings(pool, u.org_id));
    return new Response(pdf as BodyInit, { headers: {
      'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
      'Content-Disposition': `inline; filename="Oferta-${numerOferty(o).replace('/', '-')}.pdf"`,
    } });
  });
}
