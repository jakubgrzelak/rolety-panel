// Czas w Polsce. Vercel działa w UTC, więc wszystko, co „dzisiaj” albo „o 9:00”, liczymy jawnie w Europe/Warsaw.
export const STREFA = 'Europe/Warsaw';
const DNI = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];

/** Dzisiejsza data w Polsce, np. 2026-12-11. */
export const dzis = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: STREFA });

/** Opis chwili dla Claude: „piątek, 2026-12-11 12:05 (Europe/Warsaw, +01:00)”. */
export function terazDlaAI(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', {
    timeZone: STREFA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', timeZoneName: 'longOffset',
  }).formatToParts(d).map(x => [x.type, x.value]));
  const dow = DNI[new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`).getUTCDay()];
  const off = String(p.timeZoneName ?? '').replace('GMT', '') || '+00:00';
  return `${dow}, ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (strefa ${STREFA}, przesunięcie ${off})`;
}

/** Krótko po polsku: „czw 12.12, 10:00”. */
export const kiedyPl = (iso: string | Date) => new Date(iso).toLocaleString('pl-PL', {
  timeZone: STREFA, weekday: 'short', day: 'numeric', month: '2-digit', hour: '2-digit', minute: '2-digit',
});
