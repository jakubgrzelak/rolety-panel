// Cienka warstwa na Telegram Bot API (fetch, bez bibliotek). Token tylko na serwerze.
const TG_API = process.env.TELEGRAM_API_URL || 'https://api.telegram.org';   // zmiana tylko w testach (atrapa)
const token = () => {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new Error('Brak TELEGRAM_BOT_TOKEN');
  return t;
};

export async function tg<T = any>(method: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${TG_API}/bot${token()}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram ${method}: ${d.description ?? r.status}`);
  return d.result as T;
}

export type Button = { text: string; callback_data: string };
export const keyboard = (rows: Button[][]) => ({ inline_keyboard: rows });

export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function send(chatId: number, text: string, o: { html?: boolean; replyTo?: number; buttons?: Button[][] } = {}) {
  return tg<{ message_id: number }>('sendMessage', {
    chat_id: chatId, text,
    ...(o.html ? { parse_mode: 'HTML', link_preview_options: { is_disabled: true } } : {}),
    ...(o.replyTo ? { reply_parameters: { message_id: o.replyTo, allow_sending_without_reply: true } } : {}),
    ...(o.buttons ? { reply_markup: keyboard(o.buttons) } : {}),
  });
}

export function edit(chatId: number, messageId: number, text: string, o: { html?: boolean; buttons?: Button[][] } = {}) {
  return tg('editMessageText', {
    chat_id: chatId, message_id: messageId, text,
    ...(o.html ? { parse_mode: 'HTML', link_preview_options: { is_disabled: true } } : {}),
    reply_markup: keyboard(o.buttons ?? []),
  }).catch(e => console.error(e instanceof Error ? e.message : e));   // np. „message is not modified”
}

/** Plik (np. PDF oferty) jako dokument. Multipart, bo Telegram nie przyjmie pliku w JSON. */
export async function sendDocument(chatId: number, buf: Uint8Array, filename: string, o: { caption?: string; html?: boolean } = {}) {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('document', new Blob([buf as BlobPart], { type: 'application/pdf' }), filename);
  if (o.caption) form.set('caption', o.caption);
  if (o.html) form.set('parse_mode', 'HTML');
  const r = await fetch(`${TG_API}/bot${token()}/sendDocument`, { method: 'POST', body: form });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram sendDocument: ${d.description ?? r.status}`);
  return d.result as { message_id: number };
}

export const typing = (chatId: number) => tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
export const answerCallback = (id: string, text?: string) => tg('answerCallbackQuery', { callback_query_id: id, text }).catch(() => {});

/** Pobiera plik (głosówkę, zdjęcie). Bot API daje pliki do 20 MB. */
export async function download(fileId: string): Promise<{ buf: Buffer; path: string }> {
  const f = await tg<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
  if (!f.file_path) throw new Error('Telegram nie udostępnił pliku (za duży?)');
  const r = await fetch(`${TG_API}/file/bot${token()}/${f.file_path}`);
  if (!r.ok) throw new Error(`Pobieranie pliku: ${r.status}`);
  return { buf: Buffer.from(await r.arrayBuffer()), path: f.file_path };
}

/** Webhook: Telegram odsyła sekret ustawiony w setWebhook w tym nagłówku. Bez niego każdy mógłby udawać bota. */
export function validSecret(req: Request) {
  const s = process.env.TELEGRAM_WEBHOOK_SECRET;
  return !!s && req.headers.get('x-telegram-bot-api-secret-token') === s;
}
