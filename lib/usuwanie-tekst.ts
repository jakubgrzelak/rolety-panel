// Pytanie przed usunięciem: jednym zdaniem, co zniknie razem z klientem, zleceniem albo ofertą. Bez bazy, używa tego panel.
export type Rodzaj = 'klient' | 'zlecenie' | 'oferta';
export interface Zniknie { zlecenia: number; oferty: number; pliki: number; opisy: number; zadania: number; przyjete: number }

/** 1 oferta, 2 oferty, 5 ofert, 12 ofert, 22 oferty. */
export const ile = (n: number, [jeden, kilka, wiele]: [string, string, string]) =>
  `${n} ${n === 1 ? jeden : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? kilka : wiele}`;

export function pytanieUsun(rodzaj: Rodzaj, z: Zniknie, kwota: (n: number) => string) {
  const l = [
    z.zlecenia && ile(z.zlecenia, ['zlecenie', 'zlecenia', 'zleceń']), z.oferty && ile(z.oferty, ['oferta', 'oferty', 'ofert']),
    z.pliki && ile(z.pliki, ['zdjęcie lub plik', 'zdjęcia i pliki', 'zdjęć i plików']), z.opisy && ile(z.opisy, ['notatka', 'notatki', 'notatek']),
    z.zadania && ile(z.zadania, ['otwarte zadanie', 'otwarte zadania', 'otwartych zadań']),
  ].filter(Boolean) as string[];
  const lista = l.length > 1 ? `${l.slice(0, -1).join(', ')} i ${l.at(-1)}` : l[0];
  return [
    lista && `Razem z tym ${l.length === 1 && /^1 /.test(lista) ? 'zniknie' : 'znikną'}: ${lista}.`,
    z.przyjete > 0 && `Uwaga: jest tu oferta przyjęta przez klienta (${kwota(z.przyjete)}).`,
    rodzaj === 'zlecenie' && 'Klient zostanie na liście.',
    'Tego nie da się cofnąć.',
  ].filter(Boolean).join('\n');
}
