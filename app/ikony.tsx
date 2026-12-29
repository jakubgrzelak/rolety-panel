'use client';
// Ikony panelu: jedna kreska, kolor z tekstu. Emoji wyglądają inaczej na każdym telefonie, te wszędzie tak samo.
const D = {
  tel: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  mapa: 'M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  plus: 'M12 5v14M5 12h14', dzis: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', okno: 'M4 4h16v16H4zM12 4v16M4 12h16',
  osoba: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', menu: 'M4 7h16M4 12h16M4 17h16',
  szukaj: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5',
  plik: 'M6 3h8l4 4v14H6zM14 3v4h4', tarcza: 'M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z', olowek: 'M4 20l1-4L16 5l3 3L8 19z', kosz: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  dalej: 'M9 5l7 7-7 7', wroc: 'M15 5l-7 7 7 7', ok: 'M5 12.5l4.5 4.5L19 7', x: 'M6 6l12 12M18 6L6 18',
  foto: 'M4 7h4l2-2h4l2 2h4v12H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  zespol: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a7 7 0 0 1 4 6',
  czat: 'M4 5h16v11H9l-5 4z', ceny: 'M4 7h16v11H4zM12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  ustawienia: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  dzwonek: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', wyjdz: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
};
export type NazwaIkony = keyof typeof D;
export function Ikona({ n, s = 22 }: { n: NazwaIkony; s?: number }) {
  return <svg className="ikona" aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={D[n]} /></svg>;
}
