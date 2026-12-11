// Zakłada firmę i konto właściciela (albo dodaje użytkownika do istniejącej firmy).
// Użycie: node scripts/setup.ts --firma "Nazwa firmy" --email jan@example.com [--rola biuro|zaklad|monter] [--link]
// Bez --link: hasło podajesz w okienku (nie zostaje w historii terminala).
// Z --link: nikt nie wybiera hasła za użytkownika; skrypt wypisuje jednorazowy link (7 dni), przez który ustawi je sam.
// Dla istniejącego konta --link tworzy nowy link (np. gdy ktoś zapomniał hasła).
import { parseArgs } from 'node:util';
import readline from 'node:readline/promises';
import { pool, q } from '../lib/db.ts';
import { randomToken } from '../lib/crypto.ts';
import { createOrganization, createPasswordLink, createUser } from '../lib/service.ts';

const { values: a } = parseArgs({ options: {
  firma: { type: 'string' }, email: { type: 'string' }, rola: { type: 'string', default: 'wlasciciel' },
  haslo: { type: 'string' }, link: { type: 'boolean', default: false },
} });
const PANEL = process.env.PANEL_URL ?? 'http://localhost:3000';
if (!a.email || (!a.firma && !a.link)) {
  console.log('Użycie: node scripts/setup.ts --firma "Nazwa firmy" --email adres@example.com [--rola biuro|zaklad|monter] [--link]');
  process.exit(1);
}
const [existing] = await q<{ id: string }>('select id from users where email = lower($1)', [a.email.trim()]);
if (!existing) {
  if (!a.firma) { console.log('Nie ma takiego konta. Podaj --firma, żeby je założyć.'); process.exit(1); }
  let password = a.link ? randomToken(32) : (a.haslo ?? process.env.HASLO);
  if (!password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question('Hasło (min. 10 znaków): ');
    rl.close();
  }
  let [org] = await q<{ id: string }>('select id from organizations where name = $1', [a.firma]);
  if (!org) {
    org = { id: await createOrganization(a.firma) };
    console.log('Utworzono firmę:', a.firma);
  } else console.log('Firma już była:', a.firma);
  await createUser(org.id, a.email, password!, (['biuro', 'zaklad', 'monter'].includes(a.rola!) ? a.rola : 'wlasciciel') as 'wlasciciel');
  console.log(`Konto ${a.email} gotowe.`);
} else if (!a.link) {
  console.log(`Konto ${a.email} już istnieje. Dodaj --link, żeby wysłać mu nowy link do ustawienia hasła.`);
  process.exit(1);
}
if (a.link) {
  const token = await createPasswordLink(a.email);
  console.log(`\nLink do ustawienia hasła (jednorazowy, ważny 7 dni):\n${PANEL}/haslo?t=${token}\n`);
}
await pool.end();
