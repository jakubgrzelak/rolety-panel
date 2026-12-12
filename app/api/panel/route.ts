import { handle, json } from '@/lib/api.ts';
import { currentUser } from '@/lib/auth.ts';
import { dashboard, listTeam, listTelegramChats, ograniczona } from '@/lib/service.ts';
import { signedUrls } from '@/lib/storage.ts';
import { listCenniki } from '@/lib/cennik.ts';

// Jedna paczka danych dla panelu; panel odpytuje co kilkanaście sekund (odświeżanie na żywo).
export async function GET() {
  return handle(async () => {
    const u = await currentUser();
    if (!u) return json({ blad: 'Zaloguj się.' }, 401);
    const d = await dashboard(u.org_id, u.role, u.id);
    const own = u.role === 'wlasciciel';
    const ogr = ograniczona(u.role);
    const [team, chats, zdjecia, cennik] = await Promise.all([
      own ? listTeam(u.org_id) : [],
      ogr ? [] : listTelegramChats(u.org_id),
      signedUrls(u.org_id, [...d.proposals, ...d.oferty].flatMap((p: any) => p.photo_ids ?? [])),
      ogr ? { lists: [], products: [], fabrics: [], extras: [] } : listCenniki(u.org_id),
    ]);
    return json({ ...d, user: { id: u.id, email: u.email, name: u.name, role: u.role, org: u.org_name }, team, chats, zdjecia, cennik });
  });
}
