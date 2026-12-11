// Ustawia webhook bota na adres aplikacji. Uruchom raz po wdrożeniu (i po zmianie adresu):
//   PANEL_URL=https://twoja-aplikacja.vercel.app node --env-file=.env scripts/telegram-webhook.ts
// Sprawdzenie stanu: ten sam skrypt z --info
const token = process.env.TELEGRAM_BOT_TOKEN, secret = process.env.TELEGRAM_WEBHOOK_SECRET, panel = process.env.PANEL_URL;
if (!token) { console.log('Brak TELEGRAM_BOT_TOKEN'); process.exit(1); }
const api = async (m: string, body: object = {}) =>
  (await fetch(`https://api.telegram.org/bot${token}/${m}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (process.argv.includes('--info')) {
  console.log(await api('getWebhookInfo'));
} else {
  if (!secret || !panel) { console.log('Ustaw TELEGRAM_WEBHOOK_SECRET i PANEL_URL'); process.exit(1); }
  console.log(await api('setWebhook', {
    url: `${panel.replace(/\/$/, '')}/api/telegram/webhook`, secret_token: secret,
    allowed_updates: ['message', 'callback_query'], drop_pending_updates: true, max_connections: 10,
  }));
}
export {};
