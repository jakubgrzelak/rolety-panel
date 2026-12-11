import { NextResponse } from 'next/server';
import { UserError } from './service.ts';

export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

/** Ciało żądania: JSON albo formularz. */
export async function body(req: Request): Promise<Record<string, any>> {
  const ct = req.headers.get('content-type') ?? '';
  const text = await req.text();
  if (!text) return {};
  if (ct.includes('json')) return JSON.parse(text);
  return Object.fromEntries(new URLSearchParams(text));
}

/** Błędy dla użytkownika (UserError) idą do panelu jako komunikat; reszta jako „Błąd serwera” + log. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError) return json({ blad: e.message }, 400);
    if ((e as { code?: string }).code === '22P02') return json({ blad: 'Zły identyfikator.' }, 400);
    if (e instanceof SyntaxError) return json({ blad: 'Zły format danych.' }, 400);
    console.error(e);
    return json({ blad: 'Błąd serwera' }, 500);
  }
}
