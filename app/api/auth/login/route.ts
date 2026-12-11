import { body, handle, json } from '@/lib/api.ts';
import { login, tooManyAttempts } from '@/lib/auth.ts';

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
    if (tooManyAttempts(ip) || tooManyAttempts(String(b.email).toLowerCase())) return json({ blad: 'Za dużo prób. Spróbuj za kilka minut.' }, 429);
    if (!(await login(String(b.email ?? ''), String(b.password ?? '')))) return json({ blad: 'Zły e-mail lub hasło.' }, 401);
    return json({ ok: true });
  });
}
