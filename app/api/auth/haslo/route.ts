import { body, handle, json } from '@/lib/api.ts';
import { login, tooManyAttempts } from '@/lib/auth.ts';
import { usePasswordLink } from '@/lib/service.ts';

export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
    if (tooManyAttempts('haslo:' + ip)) return json({ blad: 'Za dużo prób. Spróbuj za kilka minut.' }, 429);
    const password = String(b.password ?? '');
    const { email } = await usePasswordLink(String(b.t ?? ''), password);
    await login(email, password);
    return json({ ok: true });
  });
}
