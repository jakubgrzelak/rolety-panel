// Rozmowa bota o szybkich wycenach: cena bez danych klienta, dopytanie o napęd, odszukanie wyceny z ostatnich 30 dni.
// Wiadomość z ceną można pokazać albo przesłać klientowi, więc nie ma w niej marży ani nic „tylko dla szefa”.
import { pool, q } from './db.ts';
import { audit, UserError, type ChatCtx } from './service.ts';
import { esc, answerCallback, bezPrzyciskow, edit, send, type Button } from './telegram.ts';
import { STREFA } from './czas.ts';
import { szkicDoRozmowy } from './rolety.ts';
import { montazWCenie, stawkiVat, type Pozycja } from './wycena.ts';
import { DNI_SZYBKIEJ, listSzybkie, ofertaZSzybkiej, ostatniaSzybka, pasujaOkna, pobierzSzybka, zapiszSzybka, type OpisPozycji, type StanSzybkiej } from './szybka.ts';

type Wynik = Awaited<ReturnType<typeof zapiszSzybka>>;
const actor = (c: ChatCtx) => `telegram:${c.name || c.tg_name || c.email}`;
/** Orientacyjnie, więc bez groszy: „4 356 zł”. */
export const okolo = (n: number) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0, useGrouping: 'always' } as Intl.NumberFormatOptions).format(n) + ' zł';
const linie = (opis: OpisPozycji[]) => opis.map(o => `${esc(o.tytul)}${o.szczegoly ? `\n${esc(o.szczegoly)}` : ''}`).join(opis.length > 1 ? '\n\n' : '\n');
const przyciskOferty = (id: string): Button[][] => [[{ text: '📝 Zrób z tego ofertę', callback_data: `sw:of:${id}` }]];

export function tekstSzybkiej(r: Pick<Wynik, 'wyliczenie' | 'opis' | 'inne' | 'stan'>) {
  const w = r.wyliczenie;
  return [
    `<b>Około ${okolo(w.brutto)}</b>`,
    `brutto, ${w.montaz || montazWCenie(w) ? 'z montażem' : 'bez montażu'}`,
    r.stan.firma ? `netto ${okolo(w.netto)}, VAT ${stawkiVat(w, 23).map(s => `${s.stawka}%`).join(' i ')}` : null,
    '',
    linie(r.opis),
    ...r.inne.map(i => `Kolor ${esc(i.nazwa)}: ${okolo(i.brutto)}`),
    '',
    '<i>Wycena orientacyjna, ostateczna cena po pomiarze.</i>',
  ].filter(x => x !== null).join('\n');
}

/** Cena (albo jedno pytanie, gdy czegoś brakuje). Poprzednia wersja tej samej wyceny traci przyciski: oferta powstanie z najnowszej. */
async function pokaz(ctx: ChatCtx, r: Wynik, o: { replyTo?: number; dopisek?: string | null; poprzednia?: string | null }) {
  if (o.poprzednia) await bezPrzyciskow(ctx.chat_id, Number(o.poprzednia));
  const tekst = r.pytanie ? `❓ ${esc(r.pytanie)}`
    : r.niepoliczone.length ? ['Tego nie policzę z cennika:', ...r.niepoliczone.map(n => `⚠️ ${esc(n)}`), '', 'Podaj inny wymiar albo swoją cenę.'].join('\n') : tekstSzybkiej(r);
  const buttons = r.napedy ? r.napedy.map(n => [{ text: n.etykieta, callback_data: `sw:${n.code}:${r.id}` }]).filter(([b]) => b.callback_data.length <= 64) : r.brutto != null ? przyciskOferty(r.id) : undefined;
  const msg = await send(ctx.chat_id, [tekst, o.dopisek && `\n${o.dopisek}`].filter(Boolean).join('\n'), { html: true, replyTo: o.replyTo, ...(buttons?.length && { buttons }) });
  await q('update szybkie_wyceny set tg_message_id = $2 where id = $1', [r.id, buttons?.length ? msg.message_id : null]);
}

export async function obsluzSzybka(ctx: ChatCtx, stan: StanSzybkiej, nowa: boolean, w: { messageId: number; dopisek?: string | null }) {
  const poprz = nowa ? null : await ostatniaSzybka(ctx.org_id, ctx.chat_id);
  if (poprz) stan = { ...stan, montaz: stan.montaz ?? poprz.stan.montaz, firma: stan.firma ?? poprz.stan.firma, vat_reczny: stan.vat_reczny ?? poprz.stan.vat_reczny };
  const r = await zapiszSzybka(ctx.org_id, ctx.chat_id, ctx.user_id, poprz?.id ?? null, stan);
  await pokaz(ctx, r, { replyTo: w.messageId, dopisek: w.dopisek, poprzednia: poprz?.tg_message_id });
}

/** „Był ktoś po wycenę, 3 rolety 120 na 150” albo „pokaż szybkie wyceny”. */
export async function znajdzSzybkie(ctx: ChatCtx, szukane: Pozycja[], od: string | null, doo: string | null, messageId: number) {
  const dzien = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: STREFA });
  const wszystkie = await listSzybkie(ctx.org_id);
  const wOkresie = wszystkie.filter(s => (!od || dzien(s.wyceniona_at) >= od) && (!doo || dzien(s.wyceniona_at) <= doo));
  const okna = szukane.filter(x => x.szer_cm != null || x.wys_cm != null || x.ilosc || x.produkt);
  const trafione = wOkresie.filter(s => pasujaOkna(okna, s.stan.pozycje));
  // dokładnie takiej nie ma: pokazujemy ostatnie, bo szef mógł źle zapamiętać wymiar
  const lista = (trafione.length ? trafione : wszystkie).slice(0, 5);
  const kiedy = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { timeZone: STREFA, day: 'numeric', month: 'long' });
  let msg;
  if (!lista.length) msg = await send(ctx.chat_id, `Nie mam żadnej szybkiej wyceny z ostatnich ${DNI_SZYBKIEJ} dni.`, { replyTo: messageId });
  else if (trafione.length === 1) {
    const s = lista[0];
    msg = await send(ctx.chat_id, `Mam taką wycenę z <b>${kiedy(s.wyceniona_at)}</b>:\n\n${linie(s.opis)}\n\n<b>${okolo(s.brutto!)}</b> brutto`, { html: true, replyTo: messageId, buttons: przyciskOferty(s.id) });
    await q('update szybkie_wyceny set ruszona_at = now(), chat_id = $2, tg_message_id = $3 where id = $1', [s.id, ctx.chat_id, msg.message_id]);
  } else {
    const naglowek = !trafione.length ? 'Dokładnie takiej nie mam. Ostatnie szybkie wyceny:' : trafione.length > lista.length ? `Ostatnie ${lista.length} z ${trafione.length} (reszta w panelu, w „Dziś”):` : 'Szybkie wyceny:';
    await send(ctx.chat_id, [naglowek, ...lista.map((s, i) => `\n<b>${i + 1}.</b> ${kiedy(s.wyceniona_at)}, <b>${okolo(s.brutto!)}</b>\n${linie(s.opis)}`)].join('\n'),
      { html: true, replyTo: messageId, buttons: lista.map((s, i) => [{ text: `📝 Zrób ofertę z ${i + 1}: ${okolo(s.brutto!)}`, callback_data: `sw:of:${s.id}` }]) });
  }
  await audit(pool, ctx.org_id, actor(ctx), 'Bot: odpowiedź', { chat_id: ctx.chat_id, temat: 'szybkie_wyceny', skrot: `szybkie wyceny: ${lista.map(s => `${s.opis[0]?.tytul ?? ''} ${okolo(s.brutto!)}`).join('; ') || 'brak'}`.slice(0, 400) });
}

/** Przyciski: sw:of = zrób ofertę, sw:<kod napędu> = odpowiedź na „Jaki napęd?”. */
export async function przyciskSzybkiej(ctx: ChatCtx, cb: any, op: string, id: string) {
  const messageId = Number(cb.message?.message_id);
  const s = /^[0-9a-f-]{36}$/.test(id ?? '') ? await pobierzSzybka(ctx.org_id, id) : null;
  if (!s) { await answerCallback(cb.id, 'Tej wyceny już nie ma'); return void await bezPrzyciskow(ctx.chat_id, messageId); }
  if (s.offer_id) { await answerCallback(cb.id, 'Oferta z tej wyceny już jest'); return void await bezPrzyciskow(ctx.chat_id, messageId); }
  if (op !== 'of') {
    if (!s.pytanie || !op.startsWith('naped-') || Number(s.tg_message_id) !== messageId) return answerCallback(cb.id, 'Już nieaktualne');
    await answerCallback(cb.id);
    // jedna odpowiedź dla wszystkich okien bez napędu
    const pozycje = s.stan.pozycje.map(x => x.dodatki.some(d => d.startsWith('naped-')) ? x : { ...x, dodatki: [...x.dodatki, op] });
    const wybrany = (cb.message?.reply_markup?.inline_keyboard ?? []).flat().find((b: Button) => b.callback_data === cb.data)?.text;
    await edit(ctx.chat_id, messageId, `❓ Jaki napęd?${wybrany ? ` → <b>${esc(wybrany)}</b>` : ''}`, { html: true });
    return pokaz(ctx, await zapiszSzybka(ctx.org_id, ctx.chat_id, ctx.user_id, s.id, { ...s.stan, pozycje }), {});
  }
  try {
    const o = await ofertaZSzybkiej(ctx.org_id, actor(ctx), ctx.user_id, id);
    await answerCallback(cb.id, o.nowa ? undefined : 'Oferta z tej wyceny już jest');
    await bezPrzyciskow(ctx.chat_id, messageId);
    if (!o.nowa) return;
    const [odlozony] = await q<{ kto: string | null }>(`select klient->>'imie_nazwisko' as kto from offers where chat_id = $1 and status = 'szkic'`, [ctx.chat_id]);
    await szkicDoRozmowy(ctx.org_id, o.id, ctx.chat_id);
    const pytanie = 'Dla kogo? Podaj imię, nazwisko i telefon.';
    await q(`update offers set pytanie = $2, rozmowa = rozmowa || $3::jsonb where id = $1`, [o.id, pytanie, JSON.stringify([{ kto: 'bot', rodzaj: 'pytanie', tekst: pytanie, at: new Date().toISOString() }])]);
    await send(ctx.chat_id, [
      odlozony && `Wycena${odlozony.kto ? ` dla: ${odlozony.kto}` : ''} czeka jako szkic.`,
      o.byla !== o.jest && `ℹ️ Cennik się zmienił: było ${okolo(o.byla!)}, teraz jest ${okolo(o.jest!)}.`,
      `❓ ${pytanie}`].filter(Boolean).join('\n'));
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    await answerCallback(cb.id);
    await send(ctx.chat_id, `⚠️ ${e.message}`);
  }
}
