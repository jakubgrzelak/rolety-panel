// Cienka warstwa na Telegram Bot API (fetch, bez bibliotek). Token tylko na serwerze.
const TG_API = process.env.TELEGRAM_API_URL || 'https://api.telegram.org';   // zmiana tylko w testach (atrapa)
const token = () => {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new Error('Brak TELEGRAM_BOT_TOKEN');
  return t;
};

export async function tg<T = any>(method: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${TG_API}/bot${token()}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram ${method}: ${d.description ?? r.status}`);
  return d.result as T;
}

export type Button = { text: string; callback_data: string };
export const keyboard = (rows: Button[][]) => ({ inline_keyboard: rows });

export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const LIMIT = 3900;   // Telegram przyjmuje do 4096 znaków; zapas na encje HTML

/** Dzieli długi tekst po liniach (znaczniki HTML trzymamy w obrębie linii, więc się nie rozjadą). */
export function podziel(text: string, limit = LIMIT): string[] {
  if (text.length <= limit) return [text];
  const czesci: string[] = [];
  let cur = '';
  for (let line of text.split('\n')) {
    while (line.length > limit) { if (cur) { czesci.push(cur); cur = ''; } czesci.push(line.slice(0, limit)); line = line.slice(limit); }
    if (cur && cur.length + 1 + line.length > limit) { czesci.push(cur); cur = line; }
    else cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur.trim()) czesci.push(cur);
  return czesci;
}

/** Wiadomość; za długa idzie w kilku częściach, przyciski przy ostatniej. Zwraca ostatnią. */
export async function send(chatId: number, text: string, o: { html?: boolean; replyTo?: number; buttons?: Button[][] } = {}) {
  const czesci = podziel(text);
  let ost: { message_id: number } = { message_id: 0 };
  for (const [i, t] of czesci.entries()) {
    const last = i === czesci.length - 1;
    ost = await tg<{ message_id: number }>('sendMessage', {
      chat_id: chatId, text: t,
      ...(o.html ? { parse_mode: 'HTML', link_preview_options: { is_disabled: true } } : {}),
      ...(o.replyTo && i === 0 ? { reply_parameters: { message_id: o.replyTo, allow_sending_without_reply: true } } : {}),
      ...(o.buttons && last ? { reply_markup: keyboard(o.buttons) } : {}),
    });
  }
  return ost;
}

export function edit(chatId: number, messageId: number, text: string, o: { html?: boolean; buttons?: Button[][] } = {}) {
  const czesci = podziel(text);
  // edycja jest jedną wiadomością: przy długim tekście zostaje początek i ostatnia część (zwykle status)
  const t = czesci.length > 1 ? `${czesci[0].split('\n').slice(0, 12).join('\n')}\n…\n${czesci[czesci.length - 1].split('\n').slice(-3).join('\n')}` : text;
  return tg('editMessageText', {
    chat_id: chatId, message_id: messageId, text: t,
    ...(o.html ? { parse_mode: 'HTML', link_preview_options: { is_disabled: true } } : {}),
    reply_markup: keyboard(o.buttons ?? []),
  }).catch(e => console.error(e instanceof Error ? e.message : e));   // np. „message is not modified”
}

/** Zdejmuje przyciski z wiadomości (także z pliku, którego treści nie da się edytować). */
export const bezPrzyciskow = (chatId: number, messageId: number) =>
  tg('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: keyboard([]) }).catch(() => {});

/** Plik (np. PDF oferty) jako dokument. Multipart, bo Telegram nie przyjmie pliku w JSON. */
export async function sendDocument(chatId: number, buf: Uint8Array, filename: string, o: { caption?: string; html?: boolean; buttons?: Button[][] } = {}) {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('document', new Blob([buf as BlobPart], { type: 'application/pdf' }), filename);
  if (o.caption) form.set('caption', o.caption);
  if (o.html) form.set('parse_mode', 'HTML');
  if (o.buttons?.length) form.set('reply_markup', JSON.stringify(keyboard(o.buttons)));
  const r = await fetch(`${TG_API}/bot${token()}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram sendDocument: ${d.description ?? r.status}`);
  return d.result as { message_id: number };
}

/** Zdjęcia (jako album) i PDF-y z podpisanych linków. Telegram pobiera je sam. */
export async function sendPliki(chatId: number, pliki: { url: string; pdf: boolean }[]) {
  const zdjecia = pliki.filter(p => !p.pdf);
  if (zdjecia.length === 1) await tg('sendPhoto', { chat_id: chatId, photo: zdjecia[0].url });
  else if (zdjecia.length) await tg('sendMediaGroup', { chat_id: chatId, media: zdjecia.slice(0, 10).map(p => ({ type: 'photo', media: p.url })) });
  for (const p of pliki.filter(p => p.pdf).slice(0, 5)) await tg('sendDocument', { chat_id: chatId, document: p.url });
}

export const typing = (chatId: number) => tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
export const answerCallback = (id: string, text?: string) => tg('answerCallbackQuery', { callback_query_id: id, text }).catch(() => {});

/** Pobiera plik (głosówkę, zdjęcie). Bot API daje pliki do 20 MB. */
export async function download(fileId: string): Promise<{ buf: Buffer; path: string }> {
  const f = await tg<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
  if (!f.file_path) throw new Error('Telegram nie udostępnił pliku (za duży?)');
  const r = await fetch(`${TG_API}/file/bot${token()}/${f.file_path}`, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Pobieranie pliku: ${r.status}`);
  return { buf: Buffer.from(await r.arrayBuffer()), path: f.file_path };
}

/** Webhook: Telegram odsyła sekret ustawiony w setWebhook w tym nagłówku. Bez niego każdy mógłby udawać bota. */
export function validSecret(req: Request) {
  const s = process.env.TELEGRAM_WEBHOOK_SECRET;
  return !!s && req.headers.get('x-telegram-bot-api-secret-token') === s;
}
