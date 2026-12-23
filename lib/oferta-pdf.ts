// Oferta w PDF (A4) i w tekście do Telegrama. Czcionka DejaVu Sans (wolna licencja) z polskimi znakami, osadzana w podzbiorze.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { esc } from './telegram.ts';
import { brutto, ileLat, ileRazy, inneDodatki, kwota, montazWCenie, opisGwarancji, opisM2, opisM2Pozycji, opisMontazu, opisRabatu, stawkiVat, Z_SUM_KLIENT, Z_SUM_SZEF, type Wyliczenie } from './wycena.ts';
import type { Oferta } from './rolety.ts';
import type { Settings } from './service.ts';
import { STREFA } from './czas.ts';

const dataPl = (d: Date) => d.toLocaleDateString('pl-PL', { timeZone: STREFA, day: '2-digit', month: '2-digit', year: 'numeric' });
const waznaDo = (o: Pick<Oferta, 'approved_at' | 'wazna_dni'>, s: Settings) => new Date(+new Date(o.approved_at ?? Date.now()) + (o.wazna_dni ?? s.oferta_wazna_dni) * 864e5);
export const numerOferty = (o: Pick<Oferta, 'nr' | 'approved_at'>) => o.nr ? `${o.nr}/${new Date(o.approved_at ?? Date.now()).toLocaleDateString('sv-SE', { timeZone: STREFA }).slice(0, 4)}` : 'szkic';

const linieTelegram = (w: Wyliczenie) => w.pozycje.map((p, i) => {
  const inne = inneDodatki(p), r = p.bez_napedu ?? p;
  const dod = inne.length ? `\n   + ${inne.map(d => esc(d.name)).join(', ')}` : '';
  const cena = (r.cena_jedn == null ? '<i>cena do uzupełnienia</i>' : `${ileRazy(r, p.ilosc).replace(/szt\.$/, 'szt')} × ${kwota(r.cena_jedn)} = <b>${kwota(r.razem)}</b>`)
    + (p.napedy ?? []).map(n => `\n   + ${esc(n.name)}: ${ileRazy(n, p.ilosc).replace(/szt\.$/, 'szt')} × ${kwota(n.cena_jedn)} = <b>${kwota(n.razem)}</b>`).join('');
  return `${i + 1}. <b>${esc(p.nazwa)}</b>\n   ${esc(p.opis.replace(/^[^,]+, ?/, '')) || '—'}${p.m2 ? `, ${opisM2Pozycji(p)}` : ''}${dod}\n   ${cena}`;
});

/** Podsumowanie szkicu dla szefa (przed zatwierdzeniem): pozycje, ceny, sumy, uwagi. HTML Telegrama. */
export function podgladSzkicu(o: Pick<Oferta, 'klient' | 'montaz' | 'rabat_pct' | 'rabat_zl' | 'vat_pct' | 'vat_reczny' | 'wazna_dni' | 'uwagi' | 'photo_ids'>, w: Wyliczenie) {
  const k = o.klient;
  return [
    `🧾 <b>Wycena</b>${k.imie_nazwisko ? ` – ${esc(k.imie_nazwisko)}` : ''}`,
    w.z_sum && `⚠️ <b>${Z_SUM_SZEF}</b>`,
    [k.telefon, k.adres].filter(Boolean).map(esc).join(', ') || null,
    w.vat_wg_klienta ? (k.firma ? '🏢 Firma' : '👤 Osoba prywatna') : null,
    '',
    ...linieTelegram(w),
    opisM2(w) && `📐 ${opisM2(w)}`,
    w.montaz && `🔧 Montaż: ${opisMontazu(w.montaz)} = ${kwota(w.montaz.razem)}`,
    montazWCenie(w) && `🔧 ${montazWCenie(w)}`,
    o.montaz === false && !w.montaz && '🔧 Bez montażu',
    opisGwarancji(w) && `🛡 ${esc(opisGwarancji(w)!)}`,
    '',
    opisRabatu(o) && `${opisRabatu(o)}: −${kwota(w.rabat)} netto${o.rabat_zl ? ` (${kwota(w.rabat_brutto)} brutto)` : ''}`,
    `Netto: ${kwota(w.netto)} · ${stawkiVat(w, o.vat_pct).map(s => `VAT ${s.stawka}%: ${kwota(s.vat)}`).join(' · ')}`,
    `💰 <b>Razem brutto: ${kwota(w.brutto)}</b>`,
    w.marza != null ? `<i>Marża (tylko dla Ciebie): ${kwota(w.marza)}</i>` : null,
    w.do_uzupelnienia ? `⚠️ Bez ceny: ${w.do_uzupelnienia} poz. (uzupełnisz w panelu)` : null,
    ...w.pozycje.flatMap(p => p.uwagi.map(u => `⚠️ ${esc(p.nazwa)}: ${esc(u)}`)),
    ...(w.uwagi_oferty ?? []).map(u => `⚠️ ${esc(u)}`),
    o.vat_reczny != null ? `ℹ️ VAT ${o.vat_reczny}% ustawiony tylko w tej ofercie` : null,
    o.wazna_dni ? `📅 Ważna ${o.wazna_dni} dni` : null,
    o.uwagi ? `📝 ${esc(o.uwagi)}` : null,
    o.photo_ids.length ? `📷 zdjęcia: ${o.photo_ids.length}` : null,
  ].filter(x => x !== null && x !== false).join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Gotowa oferta do przekazania klientowi (zwykły tekst, bez cen zakupu i marży). */
export function tekstDlaKlienta(o: Oferta, w: Wyliczenie, s: Settings) {
  const stawki = stawkiVat(w, o.vat_pct);
  const lines = [
    'Dzień dobry!',
    '',
    `Przesyłam ${o.rozmowa?.some(r => r.rodzaj === 'korekta') ? 'poprawioną ' : ''}ofertę nr ${numerOferty(o)}${s.firm_name ? ` od ${s.firm_name}` : ''}${(t => t ? ` (zastępuje ${t.tekst.replace(/^Korekta oferty /, '')})` : '')(o.rozmowa?.find(r => r.rodzaj === 'korekta'))}:`,
    '',
    ...w.pozycje.map((p, i) => `${i + 1}. ${p.nazwa}${p.opis.includes(',') ? ` – ${p.opis.replace(/^[^,]+, ?/, '')}` : ''}${p.m2 && !p.z_sum ? `, ${opisM2Pozycji({ m2: p.m2, ilosc: 1 })}` : ''}${inneDodatki(p).length ? `, ${inneDodatki(p).map(d => d.name.toLowerCase()).join(', ')}` : ''}: ${ileRazy(p.bez_napedu ?? p, p.ilosc)}${p.razem != null ? ` – ${kwota(brutto(p.bez_napedu ?? p, o.vat_pct))} brutto` : ''}${(p.napedy ?? []).map(n => `\n   + ${n.name}: ${ileRazy(n, p.ilosc)} – ${kwota(brutto(n, o.vat_pct))} brutto`).join('')}`),
    opisM2(w) && `${opisM2(w)}.`,
    w.montaz ? `Montaż: ${kwota(brutto(w.montaz, o.vat_pct))} brutto` : null,
    montazWCenie(w) && `${montazWCenie(w)}.`,
    opisRabatu(o) && `${opisRabatu(o)}: −${kwota(w.rabat_brutto ?? w.rabat * (1 + o.vat_pct / 100))}`,
    '',
    `Razem do zapłaty: ${kwota(w.brutto)} brutto (${stawki.length === 1 ? `VAT ${stawki[0].stawka}%` : `w tym ${stawki.map(x => `VAT ${x.stawka}%: ${kwota(x.vat)}`).join(', ')}`}).`,
    w.z_sum && Z_SUM_KLIENT,
    opisGwarancji(w) && `${opisGwarancji(w)}.`,
    `Oferta ważna do ${dataPl(waznaDo(o, s))}.`,
    '',
    'W razie pytań proszę dzwonić. Pozdrawiam!',
    s.firm_name || null, s.phone || null,
  ];
  return lines.filter(x => x !== null && x !== undefined && x !== false).join('\n');
}

// ---------- PDF ----------
// barwy Wertikal: grafit + limonkowa zieleń
const GRAFIT = rgb(0x2a / 255, 0x2c / 255, 0x2e / 255), LIME = rgb(0x95 / 255, 0xc8 / 255, 0x02 / 255), SOFT = rgb(0.36, 0.40, 0.46), LINE = rgb(0.89, 0.9, 0.92), BG = rgb(0.96, 0.97, 0.98), LIME_BG = rgb(0.955, 0.98, 0.89), OLIWKA = rgb(0x56 / 255, 0x73 / 255, 0x0f / 255);
let fonty: Promise<[Uint8Array, Uint8Array]> | null = null;
const wczytajFonty = () => (fonty ??= Promise.all(['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf'].map(f => readFile(path.join(process.cwd(), 'assets', 'fonts', f)).then(b => new Uint8Array(b)))) as Promise<[Uint8Array, Uint8Array]>);

function zawin(t: string, f: PDFFont, size: number, max: number) {
  const out: string[] = [];
  for (const akapit of t.split('\n')) {
    let line = '';
    for (const word of akapit.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(test, size) > max && line) { out.push(line); line = word; } else line = test;
    }
    out.push(line);
  }
  return out;
}

export async function ofertaPdf(o: Oferta, w: Wyliczenie, s: Settings): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [r, b] = await wczytajFonty();
  const F = await doc.embedFont(r, { subset: true }), FB = await doc.embedFont(b, { subset: true });
  doc.setTitle(`Oferta ${numerOferty(o)}`); doc.setCreator(s.firm_name || 'Panel firmy'); doc.setLanguage('pl-PL');
  const W = 595.28, H = 841.89, M = 44;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H;
  const txt = (t: string, x: number, yy: number, o2: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const f = o2.f ?? F, size = o2.size ?? 10;
    page.drawText(t, { x: o2.right ? x - f.widthOfTextAtSize(t, size) : x, y: yy, size, font: f, color: o2.color ?? rgb(0.09, 0.13, 0.18) });
  };

  // nagłówek
  page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: GRAFIT });
  znak(page, M, H - 46, 36);
  txt(s.firm_name || 'Oferta', M + 44, H - 44, { f: FB, size: 20, color: rgb(1, 1, 1) });
  txt([s.address, s.phone].filter(Boolean).join('  ·  '), M + 44, H - 64, { size: 9.5, color: rgb(0.85, 0.89, 0.95) });
  txt(`OFERTA nr ${numerOferty(o)}`, W - M, H - 44, { f: FB, size: 14, color: rgb(1, 1, 1), right: true });
  txt(`z dnia ${dataPl(new Date(o.approved_at ?? Date.now()))}  ·  ważna do ${dataPl(waznaDo(o, s))}`, W - M, H - 64, { size: 9.5, color: rgb(0.85, 0.89, 0.95), right: true });
  y = H - 124;

  // klient
  txt('DLA', M, y, { f: FB, size: 8.5, color: SOFT });
  y -= 15;
  txt(o.klient.imie_nazwisko || '—', M, y, { f: FB, size: 12.5 });
  y -= 14;
  for (const l of [o.klient.adres, o.klient.telefon].filter(Boolean) as string[]) { txt(l, M, y, { size: 10, color: SOFT }); y -= 13; }
  y -= 14;
  if (w.z_sum) {
    const linie = zawin(Z_SUM_KLIENT, FB, 10, W - 2 * M - 16), h = linie.length * 13 + 12;
    page.drawRectangle({ x: M - 6, y: y - h + 14, width: W - 2 * M + 12, height: h, color: LIME_BG });
    linie.forEach((l, i) => txt(l, M + 4, y - i * 13, { f: FB, size: 10 }));
    y -= h + 12;
  }

  // tabela
  const cols = [{ x: M, w: 22, t: 'Lp.' }, { x: M + 22, w: 268, t: 'Produkt' }, { x: M + 290, w: 40, t: 'Ilość', r: true }, { x: M + 330, w: 88, t: 'Cena netto', r: true }, { x: M + 418, w: 89, t: 'Wartość netto', r: true }];
  const header = () => {
    page.drawRectangle({ x: M - 6, y: y - 6, width: W - 2 * M + 12, height: 20, color: BG });
    for (const c of cols) txt(c.t.toUpperCase(), c.r ? c.x + c.w : c.x, y, { f: FB, size: 8, color: SOFT, right: c.r });
    y -= 22;
  };
  header();
  const wiersz = (lp: string, tytul: string, opis: string[], ilosc: string, cena: string, wartosc: string) => {
    const lines = [...zawin(tytul, FB, 10.5, cols[1].w - 8).map(t => ({ t, f: FB, s: 10.5 })), ...opis.flatMap(o2 => zawin(o2, F, 9, cols[1].w - 8)).map(t => ({ t, f: F, s: 9 }))];
    const h = lines.length * 12.5 + 8;
    if (y - h < 150) { page = doc.addPage([W, H]); y = H - M; header(); }
    txt(lp, cols[0].x, y, { size: 10, color: SOFT });
    let yy = y;
    for (const l of lines) { txt(l.t, cols[1].x, yy, { f: l.f, size: l.s, color: l.f === F ? SOFT : undefined }); yy -= 12.5; }
    txt(ilosc, cols[2].x + cols[2].w, y, { size: 10, right: true });
    txt(cena, cols[3].x + cols[3].w, y, { size: 10, right: true });
    txt(wartosc, cols[4].x + cols[4].w, y, { f: FB, size: 10, right: true });
    y -= h;
    page.drawLine({ start: { x: M - 6, y: y + 6 }, end: { x: W - M + 6, y: y + 6 }, thickness: 0.6, color: LINE });
    y -= 6;
  };
  const stawki = stawkiVat(w, o.vat_pct);
  w.pozycje.forEach((p, i) => {
    const opis = [p.opis.replace(/^[^,]+, ?/, ''), p.m2 && `powierzchnia ${opisM2Pozycji(p)}`, ...inneDodatki(p).map(d => `+ ${d.name}`), stawki.length > 1 && `VAT ${p.vat}%`].filter((x): x is string => !!x);
    const r = p.bez_napedu ?? p;
    wiersz(String(i + 1), p.nazwa, opis, ileRazy(r, p.ilosc), r.cena_jedn == null ? 'do ustalenia' : kwota(r.cena_jedn), r.razem == null ? '—' : kwota(r.razem));
    for (const n of p.napedy ?? []) wiersz('', n.name, [`do pozycji ${i + 1}, ${kwota(brutto(n, o.vat_pct))} brutto`], ileRazy(n, p.ilosc), kwota(n.cena_jedn), kwota(n.razem));
  });
  if (w.montaz) wiersz(String(w.pozycje.length + 1), 'Montaż', [], `${w.montaz.ilosc} szt.`, w.montaz.pct ? '' : kwota(w.montaz.cena), kwota(w.montaz.razem));
  const m2 = opisM2(w);
  if (m2) { txt(m2, cols[1].x, y, { f: FB, size: 10 }); y -= 18; }
  const wCenie = montazWCenie(w);
  if (wCenie) { txt(wCenie, cols[1].x, y, { size: 9, color: SOFT }); y -= 16; }

  // sumy
  y -= 6;
  const suma = (l: string, v: string, mocno = false) => {
    txt(l, W - M - 200, y, { size: mocno ? 12 : 10, f: mocno ? FB : F, color: mocno ? undefined : SOFT });
    txt(v, W - M, y, { size: mocno ? 12 : 10, f: mocno ? FB : F, right: true });
    y -= mocno ? 20 : 15;
  };
  if (opisRabatu(o)) { suma('Wartość netto', kwota(w.netto_przed_rabatem)); suma(opisRabatu(o)!, '−' + kwota(w.rabat)); }
  suma('Razem netto', kwota(w.netto));
  for (const x of stawki) suma(stawki.length > 1 ? `VAT ${x.stawka}% od ${kwota(x.netto)}` : `VAT ${x.stawka}%`, kwota(x.vat));
  y -= 10;
  page.drawRectangle({ x: W - M - 210, y: y - 8, width: 216, height: 26, color: LIME });
  txt('DO ZAPŁATY', W - M - 200, y, { f: FB, size: 10.5, color: GRAFIT });
  txt(kwota(w.brutto), W - M, y, { f: FB, size: 12.5, color: GRAFIT, right: true });
  y -= 40;

  // gwarancja: wyróżniona, bo ma przekonać klienta
  const gwar = w.gwarancje ?? [];
  if (gwar.length) {
    const kol = Math.min(3, gwar.length), szer = (W - 2 * M - 12) / kol;
    const rzedy = Array.from({ length: Math.ceil(gwar.length / kol) }, (_, i) => gwar.slice(i * kol, i * kol + kol).map(g => ({ lata: ileLat(g.lata), na: zawin(`na ${g.nazwa}`, F, 10, szer - 14) })));
    const wys = rzedy.map(x => 30 + 13 * Math.max(...x.map(g => g.na.length)));
    const h = 26 + wys.reduce((s, x) => s + x, 0);
    if (y - h < 52) { page = doc.addPage([W, H]); y = H - M; }
    page.drawRectangle({ x: M - 6, y: y - h + 10, width: W - 2 * M + 12, height: h, color: LIME_BG });
    page.drawRectangle({ x: M - 6, y: y - h + 10, width: 4, height: h, color: LIME });
    txt('GWARANCJA', M + 10, y - 7, { f: FB, size: 8.5, color: OLIWKA });
    let yy = y - 30;
    rzedy.forEach((rzad, i) => {
      rzad.forEach((g, j) => {
        const x = M + 10 + j * szer;
        txt(g.lata, x, yy, { f: FB, size: 18, color: GRAFIT });
        g.na.forEach((l, n) => txt(l, x, yy - 15 - n * 13, { size: 10 }));
      });
      yy -= wys[i];
    });
    y -= h + 14;
  }

  const uwagi = [w.do_uzupelnienia ? 'Pozycje „do ustalenia” zostaną wycenione po potwierdzeniu szczegółów.' : '', o.uwagi, s.oferta_stopka].filter(Boolean).join('\n');
  if (uwagi) {
    txt('UWAGI', M, y, { f: FB, size: 8.5, color: SOFT });
    y -= 14;
    for (const l of zawin(uwagi, F, 9.5, W - 2 * M)) { if (y < 60) { page = doc.addPage([W, H]); y = H - M; } txt(l, M, y, { size: 9.5 }); y -= 13; }
  }
  // stopka na każdej stronie
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p;
    page.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.6, color: LINE });
    txt(`${s.firm_name || ''}  ·  Oferta ${numerOferty(o)}`, M, 26, { size: 8, color: SOFT });
    txt(`strona ${i + 1} z ${pages.length}`, W - M, 26, { size: 8, color: SOFT, right: true });
  });
  return doc.save();
}

/** Znak Wertikal (koło z żaluzją, wektor z logo) na grafitowym tle nagłówka. (x, y) = lewa krawędź koła i jego środek w pionie, h = wysokość. */
function znak(page: PDFPage, x: number, cy: number, h: number) {
  const k = h / 872, ox = x - 211 * k, oy = cy + 588 * k;   // współrzędne SVG (y w dół) → PDF
  page.drawCircle({ x: x + 436 * k, y: cy, size: 436 * k, color: LIME });
  for (const d of ['M609 284H1300V398H496Z', 'M609 441H1300V550H496Z', 'M606 594H1300V704H496Z', 'M606 748H1300V859H491Z', 'M821 390H857V756H821Z'])
    page.drawSvgPath(d, { x: ox, y: oy, scale: k, color: GRAFIT });
}
