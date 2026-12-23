// Bot nigdy nie milczy: praca nad wiadomością ma limit czasu, a błąd albo przekroczenie limitu zawsze kończy się odpowiedzią.
// Vercel ucina funkcję po maxDuration (120 s) bez śladu, więc odzywamy się wcześniej.
export const LIMIT_PRACY_MS = 90_000;

/** Stan pracy nad jedną wiadomością. Po limicie nic już nie zapisujemy: szef dostał prośbę o ponowne wysłanie. */
export interface Straz { minal: boolean }
export class PoCzasie extends Error {}
export const sprawdzCzas = (s?: Straz) => { if (s?.minal) throw new PoCzasie('Minął limit czasu na tę wiadomość'); };

/** Uruchamia pracę; gdy się wysypie albo trwa za długo, wywołuje `klopot` (dokładnie raz) i kończy. */
export async function pilnuj(praca: (s: Straz) => Promise<void>, klopot: (e: unknown, poCzasie: boolean) => Promise<void>, limitMs = LIMIT_PRACY_MS) {
  const s: Straz = { minal: false };
  let budzik: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, odrzuc) => { budzik = setTimeout(() => { s.minal = true; odrzuc(new PoCzasie('Minął limit czasu na tę wiadomość')); }, limitMs); });
  const zadanie = praca(s);
  zadanie.catch(() => {});   // spóźniony błąd po limicie: szef już dostał odpowiedź
  try { await Promise.race([zadanie, limit]); }
  catch (e) { await klopot(e, s.minal); }
  finally { clearTimeout(budzik); }
}

/** Druga próba po chwili, np. gdy Telegram nie odpowiedział. */
export async function dwaRazy<T>(fn: () => Promise<T>, przerwaMs = 1500): Promise<T> {
  try { return await fn(); }
  catch { await new Promise(r => setTimeout(r, przerwaMs)); return fn(); }
}
