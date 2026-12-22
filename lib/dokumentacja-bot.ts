// Rozmowa bota o dokumentacji: zdjęcie / PDF / opis → od razu do zlecenia, z przyciskami [Cofnij] [Inne zlecenie].
// Bez „Zatwierdź”, bo wpis nic nie zmienia w ofercie ani etapach i da się go cofnąć jednym kliknięciem.
// Gdy nie wiadomo, które zlecenie, bot pokazuje przyciski z klientami; propozycja czeka, a kolejne zdjęcia dochodzą do niej.
import { pool, q, tx } from './db.ts';
import { audit, type ChatCtx } from './service.ts';
import type { Dane } from './akcje.ts';
import { dodajWpis, dopnijPliki, przeniesWpis, ustawCeny, usunWpis } from './dokumentacja.ts';
import { pasujeKlient } from './odpowiedzi.ts';
import { noweZlecenie, znajdzLubDodajKlienta } from './rolety.ts';
import { answerCallback, edit, esc, send, type Button } from './telegram.ts';

interface Zl { id: string; nr: number; title: string; stage: string; klient: string | null }
interface Prop { id: string; status: string; data: Dane & { z_cenami?: boolean }; photo_ids: string[]; result: { id: string } | null; tg_message_id: string | null; chat_id: string | null }
const actor = (c: ChatCtx) => `telegram:${c.name || c.tg_name || c.email}`;
const wToku = (z: Zl) => !['zamontowane', 'anulowane'].includes(z.stage);

const zlecenia = (orgId: string) => q<Zl>(`select z.id, z.nr, z.title, z.stage, c.name as klient from orders z left join clients c on c.id = z.client_id
  where z.org_id = $1 and z.stage <> 'anulowane' order by z.updated_at desc limit 500`, [orgId]);

/** Zlecenie z wiadomości: po numerze albo nazwisku (jedno w toku wygrywa z zakończonymi). Niejednoznaczne = lista do wyboru. */
export function dopasujZlecenie(lista: Zl[], nr: number | null, klient: string | null): { zl: Zl | null; wybor: Zl[]; nieznany: boolean } {
  const poNr = nr ? lista.find(z => z.nr === nr) : null;
  if (poNr && pasujeKlient(klient, poNr.klient)) return { zl: poNr, wybor: [], nieznany: false };
  if (klient) {
    const pasuje = lista.filter(z => pasujeKlient(klient, z.klient)), otwarte = pasuje.filter(wToku);
    const zl = pasuje.length === 1 ? pasuje[0] : otwarte.length === 1 ? otwarte[0] : null;
    if (zl) return { zl, wybor: [], nieznany: false };
    if (pasuje.length) return { zl: null, wybor: pasuje.slice(0, 6), nieznany: false };
  }
  return { zl: null, wybor: lista.filter(wToku).slice(0, 6), nieznany: !!klient };
}

const etykieta = (z: Zl) => `${z.klient ?? 'bez klienta'} · nr ${z.nr}${z.title ? ` · ${z.title}` : ''}`.slice(0, 60);
const ileZdjec = (n: number) => n === 1 ? '1 plik' : n < 5 ? `${n} pliki` : `${n} plików`;
const opisWpisu = (p: Prop) => [p.photo_ids.length ? `📷 ${ileZdjec(p.photo_ids.length)}` : null, p.data.opis ? `📝 ${esc(p.data.opis)}` : null].filter(Boolean).join('\n');

const pobierz = async (orgId: string, id: string) => (await q<Prop>(`select id, status, data, photo_ids, result, tg_message_id, chat_id from proposals where id = $1 and org_id = $2 and action = 'dokumentacja'`, [id, orgId]))[0];

const przyciskiWyboru = (p: Prop, wybor: Zl[], przenosiny = false): Button[][] => [
  ...wybor.map(z => [{ text: etykieta(z), callback_data: `dk:zl:${p.id}:${z.nr}` }]),
  ...(!przenosiny && p.data.klient?.imie_nazwisko ? [[{ text: `➕ Nowe zlecenie: ${p.data.klient.imie_nazwisko}`.slice(0, 60), callback_data: `dk:nowe:${p.id}` }]] : []),
  [przenosiny ? { text: '← Zostaw, jak jest', callback_data: `dk:zost:${p.id}` } : { text: '✖️ Pomiń', callback_data: `dk:cof:${p.id}` }],
];

async function widokZapisany(orgId: string, p: Prop): Promise<{ tekst: string; buttons: Button[][] } | null> {
  const [w] = await q<{ nr: number; z_cenami: boolean; klient: string | null }>(`select z.nr, w.z_cenami, c.name as klient from order_docs w join orders z on z.id = w.order_id
    left join clients c on c.id = z.client_id where w.id = $1 and w.org_id = $2`, [p.result?.id, orgId]);
  if (!w) return null;
  return {
    tekst: [`📁 <b>Zapisane w zleceniu nr ${w.nr}</b>${w.klient ? ` · ${esc(w.klient)}` : ''}`, opisWpisu(p), w.z_cenami && '🔒 Mogą tu być ceny, więc zakład i monter tego nie widzą.'].filter(Boolean).join('\n'),
    buttons: [[{ text: '↩️ Cofnij', callback_data: `dk:cof:${p.id}` }, { text: '📁 Inne zlecenie', callback_data: `dk:inne:${p.id}` }],
      ...(w.z_cenami ? [[{ text: '👁 Pokaż zakładowi i monterowi', callback_data: `dk:pokaz:${p.id}` }]] : [])],
  };
}

/** Pokazuje aktualny stan propozycji: edytuje starą wiadomość albo wysyła nową. */
async function pokaz(orgId: string, chatId: number, id: string, o: { nowa?: boolean; replyTo?: number; dopisek?: string | null } = {}) {
  const p = await pobierz(orgId, id);
  const v = await widokZapisany(orgId, p);
  if (!v) return;
  const tekst = [v.tekst, o.dopisek].filter(Boolean).join('\n\n');
  if (!o.nowa && p.tg_message_id) return void await edit(chatId, Number(p.tg_message_id), tekst, { html: true, buttons: v.buttons });
  const msg = await send(chatId, tekst, { html: true, replyTo: o.replyTo, buttons: v.buttons });
  await q('update proposals set tg_message_id = $2 where id = $1', [id, msg.message_id]);
}

/** Zapis czekającej propozycji do zlecenia. Blokada wiersza: dwa kliknięcia nie zrobią dwóch wpisów. */
async function zapisz(orgId: string, who: string, id: string, orderId: string | null) {
  return tx(async c => {
    const { rows: [p] } = await c.query<Prop>(`select * from proposals where id = $1 and org_id = $2 and action = 'dokumentacja' for update`, [id, orgId]);
    if (!p || p.status !== 'czeka') return false;
    if (!orderId) {
      const kl = await znajdzLubDodajKlienta(c, orgId, who, p.data.klient);
      // tytuł zlecenia widzi też zakład, więc opis z cenami do niego nie trafia
      orderId = (await noweZlecenie(c, orgId, who, { client_id: kl.id, title: (!p.data.z_cenami && p.data.opis?.slice(0, 80)) || 'Zapytanie', address: p.data.klient.adres ?? '', stage: 'zapytanie' })).id;
    }
    const w = await dodajWpis(c, orgId, who, { order_id: orderId, opis: p.data.opis ?? '', z_cenami: !!p.data.z_cenami, pliki: p.photo_ids, source: 'telegram' });
    await c.query(`update proposals set status = 'zatwierdzona', decided_by = $2, decided_at = now(), result = $3, data = data || $4::jsonb where id = $1`,
      [id, who, JSON.stringify({ id: w.id, tekst: `Zapisane w zleceniu nr ${w.nr}.` }), JSON.stringify({ nr_zlecenia: w.nr })]);
    return true;
  });
}

/** Wybór zlecenia w panelu („Do zatwierdzenia”). */
export async function przypiszZPanelu(orgId: string, who: string, id: string, orderId: string) {
  const ok = await zapisz(orgId, who, id, orderId);
  const p = ok ? await pobierz(orgId, id) : null;
  if (p?.chat_id) { await q('delete from telegram_pending where chat_id = $1', [p.chat_id]); await pokaz(orgId, Number(p.chat_id), id); }
  return ok;
}

export async function obsluzDokumentacje(ctx: ChatCtx, d: { dane: Dane; podsumowanie: string; z_cenami?: boolean }, model: string,
  w: { tekst: string; rodzaj: string; zdjecia: { id: string }[]; mediaGroup: string | null; messageId: number }) {
  let pliki = w.zdjecia.map(z => z.id);
  // album: wszystkie zdjęcia grupy, także te, których AI nie oglądało
  if (w.mediaGroup) pliki = [...new Set([...pliki, ...(await q<{ id: string }>(`select id from files where org_id = $1 and media_group = $2 order by created_at`, [ctx.org_id, w.mediaGroup])).map(f => f.id)])];
  // propozycja, która czeka na wybór zlecenia: odpowiedź „Kowalski” albo kolejne zdjęcie bez podpisu ją uzupełnia
  const [czeka] = await q<Prop>(`select id, status, data, photo_ids, result, tg_message_id, chat_id from proposals where org_id = $1 and chat_id = $2 and action = 'dokumentacja' and status = 'czeka'
    and created_at > now() - interval '30 minutes' order by created_at desc limit 1`, [ctx.org_id, ctx.chat_id]);
  const laczy = !!czeka && (!pliki.length || !w.tekst);
  const nowyOpis = d.dane.opis || d.dane.tytul || (laczy ? '' : w.tekst), staryOpis = laczy ? czeka.data.opis ?? '' : '';
  const opis = !staryOpis || nowyOpis.includes(staryOpis) ? nowyOpis : [staryOpis, nowyOpis].filter(Boolean).join('\n');
  if (laczy) pliki = [...new Set([...czeka.photo_ids, ...pliki])];
  await q('delete from telegram_pending where chat_id = $1', [ctx.chat_id]);
  if (!opis && !pliki.length) {
    await q(`insert into telegram_pending (chat_id, text, question) values ($1,$2,$3)`, [ctx.chat_id, w.tekst, 'Co dopisać do dokumentacji zlecenia?']);
    return void await send(ctx.chat_id, '❓ Co dopisać? Wyślij zdjęcie albo opis.', { replyTo: w.messageId });
  }
  const klient = d.dane.klient.imie_nazwisko || d.dane.klient.telefon ? d.dane.klient : laczy ? czeka.data.klient : d.dane.klient;
  const { zl, wybor, nieznany } = dopasujZlecenie(await zlecenia(ctx.org_id), d.dane.nr_zlecenia, klient.imie_nazwisko);
  const dane = { ...d.dane, tytul: null, opis: opis || null, klient, nr_zlecenia: zl?.nr ?? null, z_cenami: !!(d.z_cenami || (laczy && czeka.data.z_cenami)) };

  let id: string;
  if (laczy) {
    id = czeka.id;
    await q(`update proposals set data = $2, photo_ids = $3, media_group = coalesce($4, media_group) where id = $1`, [id, JSON.stringify(dane), pliki, w.mediaGroup]);
    if (czeka.tg_message_id) await edit(ctx.chat_id, Number(czeka.tg_message_id), '📁 <i>Ciąg dalszy niżej.</i>', { html: true });
  } else [{ id }] = await q<{ id: string }>(`insert into proposals (org_id, chat_id, user_id, input_kind, input_text, photo_ids, media_group, action, data, summary, model)
      values ($1,$2,$3,$4,$5,$6,$7,'dokumentacja',$8,$9,$10) returning id`,
    [ctx.org_id, ctx.chat_id, ctx.user_id, w.rodzaj, w.tekst, pliki, w.mediaGroup, JSON.stringify(dane), d.podsumowanie, model]);

  const uslyszalem = w.rodzaj === 'glos' ? `<i>Usłyszałem: „${esc(w.tekst.replace(/\s+/g, ' ').slice(0, 300))}”</i>` : null;
  if (zl) {
    await zapisz(ctx.org_id, actor(ctx), id, zl.id);
    return pokaz(ctx.org_id, ctx.chat_id, id, { nowa: true, replyTo: w.messageId, dopisek: uslyszalem });
  }
  const p = await pobierz(ctx.org_id, id);
  const pytanie = nieznany ? `Nie mam zlecenia dla: ${klient.imie_nazwisko}. Gdzie to zapisać?` : 'Do którego zlecenia to zapisać?';
  const msg = await send(ctx.chat_id, [opisWpisu(p), `❓ <b>${esc(pytanie)}</b>\nWybierz albo napisz nazwisko klienta.`, uslyszalem].filter(Boolean).join('\n\n'), { html: true, replyTo: w.messageId, buttons: przyciskiWyboru(p, wybor) });
  await q('update proposals set tg_message_id = $2 where id = $1', [id, msg.message_id]);
  await q(`insert into telegram_pending (chat_id, text, question) values ($1,$2,$3)`, [ctx.chat_id, `(dokumentacja zlecenia) ${opis || 'zdjęcie bez opisu'}`, pytanie]);
}

/** Spóźnione zdjęcie z albumu, którego wpis jest już zapisany. */
export async function dopnijSpoznione(ctx: ChatCtx, group: string, plikId: string) {
  const [p] = await q<{ id: string; wpis: string }>(`update proposals p set photo_ids = array_append(photo_ids, $3::uuid) where org_id = $1 and media_group = $2 and action = 'dokumentacja' and status = 'zatwierdzona'
    and exists (select 1 from order_docs w where w.id::text = p.result->>'id') returning id, result->>'id' as wpis`, [ctx.org_id, group, plikId]);
  if (!p) return false;
  await dopnijPliki(pool, ctx.org_id, p.wpis, [plikId]);
  await pokaz(ctx.org_id, ctx.chat_id, p.id);
  return true;
}

export async function przyciskDokumentacji(ctx: ChatCtx, cb: any, op: string, id: string, arg?: string) {
  const p = id ? await pobierz(ctx.org_id, id) : undefined;
  if (!p) return answerCallback(cb.id, 'Nieznana akcja');
  const who = actor(ctx), msgId = Number(cb.message?.message_id);
  try {
    if (p.status === 'odrzucona') return void await answerCallback(cb.id, 'To już cofnięte');
    if (op === 'zl' || op === 'nowe') {
      const [z] = op === 'zl' ? await q<{ id: string }>(`select id from orders where org_id = $1 and nr = $2`, [ctx.org_id, Number(arg) || 0]) : [];
      if (op === 'zl' && !z) return void await answerCallback(cb.id, 'Nie ma takiego zlecenia');
      if (p.status === 'czeka') { await zapisz(ctx.org_id, who, id, z?.id ?? null); await q('delete from telegram_pending where chat_id = $1', [ctx.chat_id]); }
      else if (z && p.result) await przeniesWpis(pool, ctx.org_id, who, p.result.id, z.id);
      await answerCallback(cb.id, 'Zapisane');
      return pokaz(ctx.org_id, ctx.chat_id, id);
    }
    if (op === 'cof') {
      if (p.status === 'czeka') await q('delete from telegram_pending where chat_id = $1', [ctx.chat_id]);
      else if (p.result) await usunWpis(ctx.org_id, who, p.result.id);
      await q(`update proposals set status = 'odrzucona', decided_by = $2, decided_at = now() where id = $1`, [id, who]);
      await answerCallback(cb.id, 'Cofnięte');
      return void await edit(ctx.chat_id, msgId, p.status === 'czeka' ? '✖️ Pominięte, nic nie zapisałem.' : '↩️ Cofnięte. Usunąłem to z dokumentacji zlecenia.', { html: true });
    }
    if (op === 'inne') {
      await answerCallback(cb.id);
      const lista = (await zlecenia(ctx.org_id)).filter(z => wToku(z) && z.nr !== p.data.nr_zlecenia).slice(0, 8);
      return void await edit(ctx.chat_id, msgId, `${opisWpisu(p)}\n\n❓ <b>Do którego zlecenia przenieść?</b>`, { html: true, buttons: przyciskiWyboru(p, lista, true) });
    }
    if (op === 'pokaz' && p.result) await ustawCeny(ctx.org_id, who, p.result.id, false);
    await answerCallback(cb.id, op === 'pokaz' ? 'Zakład i monter już to widzą' : undefined);
    return pokaz(ctx.org_id, ctx.chat_id, id);
  } catch (e) {
    console.error('Przycisk dokumentacji:', e);
    await send(ctx.chat_id, `⚠️ Nie udało się: ${e instanceof Error ? e.message : String(e)}`);
  }
}
