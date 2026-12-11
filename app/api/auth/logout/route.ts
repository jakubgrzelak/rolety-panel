import { json } from '@/lib/api.ts';
import { logout } from '@/lib/auth.ts';

export async function POST() {
  await logout();
  return json({ ok: true });
}
