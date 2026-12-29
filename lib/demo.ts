// Firma demo do pokazów: osobna firma z przykładowym cennikiem i zleceniami na różnych etapach (daty liczone od dziś).
// Zakłada ją właściciel prawdziwej firmy z Ustawień. „Resetuj demo” czyści wszystko i wgrywa od nowa. Prawdziwej firmy nie dotyka.
import { pool, q, tx, type Tx } from './db.ts';
import { hashPassword, randomToken } from './crypto.ts';
import { audit, createOrganization, createUser, getSettings, syncAutoTasks, UserError } from './service.ts';
import { wczytajKatalog, wgrajPrzykladowyCennik } from './cennik.ts';
import { dobierzGwarancje, policzOferte, telNorm, type Pozycja } from './wycena.ts';
import { dzis, STREFA } from './czas.ts';

/** Firma demo dla prawdziwej firmy albo (gdy orgId to samo demo) ona sama. */
async function demoDla(orgId: string) {
  const [s] = await q<{ org_id: string; demo_dla: string | null }>(
    `select org_id, demo_dla from settings where demo_dla = $1 or (org_id = $1 and demo_dla is not null)`, [orgId]);
  return s ?? null;
}
export async function czyDemo(orgId: string) {
  const [s] = await q<{ demo_dla: string | null }>(`select demo_dla from settings where org_id = $1`, [orgId]);
  return !!s?.demo_dla;
}

export async function stanDemo(orgId: string, userId: string) {
  const d = await demoDla(orgId);
  if (!d) return { jest: false as const };
  const loginy = await q<{ email: string; role: string; name: string }>(`select email, role, name from users where org_id = $1 order by role = 'wlasciciel' desc, role`, [d.org_id]);
  const [tg] = await q<{ n: number }>(`select count(*)::int n from telegram_chats where org_id = $1 and wraca_do = $2`, [d.org_id, userId]);
  const [moj] = await q<{ n: number }>(`select count(*)::int n from telegram_chats where user_id = $1`, [userId]);
  return { jest: true as const, toDemo: d.org_id === orgId, loginy, telegramWDemo: tg.n > 0, mamTelegram: moj.n > 0 };
}

const haslo = () => randomToken(9).replace(/[-_]/g, 'x').slice(0, 12);

/** Zakłada firmę demo (z kontami: właściciel, zakład, monter) i wgrywa dane. Hasło pokazujemy raz. */
export async function utworzDemo(orgId: string, actor: string) {
  if (await demoDla(orgId)) throw new UserError('Firma demo już jest.');
  const s = await getSettings(pool, orgId);
  const nazwa = `${s.firm_name || 'Firma'} – demo`;
  const demoId = await createOrganization(nazwa, { firm_name: s.firm_name, address: s.address });
  await q(`update settings set demo_dla = $2, phone = $3, vat_pct = $4, oferta_wazna_dni = $5, oferta_stopka = $6, gwarancje = $7, narzedzia_test = true, test_mode = true, ai_enabled = true where org_id = $1`,
    [demoId, orgId, s.phone, s.vat_pct, s.oferta_wazna_dni, s.oferta_stopka, JSON.stringify(s.gwarancje)]);
  const [ja] = await q<{ name: string }>(`select name from users where org_id = $1 and email = $2`, [orgId, actor]);
  const pw = haslo(), tag = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'demo';
  await createUser(demoId, `szef.${tag}@demo.local`, pw, 'wlasciciel', ja?.name || 'Szef');
  await createUser(demoId, `zaklad.${tag}@demo.local`, pw, 'zaklad', 'Marek (zakład)');
  await createUser(demoId, `monter.${tag}@demo.local`, pw, 'monter', 'Tomek (monter)');
  await audit(pool, orgId, actor, 'Utworzono firmę demo', { demoId });
  await wgrajDane(demoId);
  return { haslo: pw };
}

export async function noweHasloDemo(orgId: string, actor: string) {
  const d = await demoDla(orgId);
  if (!d) throw new UserError('Nie ma firmy demo.');
  const pw = haslo();
  await q(`update users set password_hash = $2 where org_id = $1`, [d.org_id, hashPassword(pw)]);
  await q(`delete from sessions where user_id in (select id from users where org_id = $1)`, [d.org_id]);
  return { haslo: pw };
}

/** Czyści dane demo (oferty, zlecenia, klientów, zadania, cennik, historię) i wgrywa od nowa. Konta i Telegram zostają. */
export async function resetDemo(orgId: string, actor: string) {
  const d = await demoDla(orgId);
  if (!d) throw new UserError('Reset działa tylko dla firmy demo.');
  const id = d.org_id;
  await tx(async c => {
    for (const t of ['szybkie_wyceny', 'offers', 'orders', 'clients', 'tasks', 'proposals', 'notes', 'alerts', 'files', 'price_lists', 'extras', 'audit_log'])
      await c.query(`delete from ${t} where org_id = $1`, [id]);
    await c.query(`delete from telegram_pending where chat_id in (select chat_id from telegram_chats where org_id = $1)`, [id]);
  });
  await wgrajDane(id);
  await audit(pool, id, actor, 'Zresetowano dane demo', {});
  return { ok: true };
}

/** Przełącza Telegram zalogowanej osoby na firmę demo (i z powrotem). Bot pisze wtedy do demo, nie do prawdziwej firmy. */
export async function telegramDemo(orgId: string, userId: string, actor: string, naDemo: boolean) {
  const d = await demoDla(orgId);
  if (!d || d.org_id === orgId) throw new UserError('Przełączasz z konta prawdziwej firmy.');
  if (naDemo) {
    const [szef] = await q<{ id: string }>(`select id from users where org_id = $1 and role = 'wlasciciel' order by created_at limit 1`, [d.org_id]);
    const r = await q(`update telegram_chats set org_id = $2, user_id = $3, wraca_do = $1 where user_id = $1 returning chat_id`, [userId, d.org_id, szef.id]);
    if (!r.length) throw new UserError('Najpierw połącz swój Telegram (przycisk wyżej).');
  } else {
    await q(`update telegram_chats set org_id = $2, user_id = $1, wraca_do = null where wraca_do = $1`, [userId, orgId]);
  }
  await q(`delete from telegram_pending where chat_id in (select chat_id from telegram_chats where user_id = $1 or wraca_do = $1)`, [userId]);
  await q(`update offers set chat_id = null where status = 'szkic' and chat_id in (select chat_id from telegram_chats where user_id = $1 or wraca_do = $1)`, [userId]);
  await audit(pool, orgId, actor, naDemo ? 'Telegram przełączony na demo' : 'Telegram wrócił z demo', {});
}

// ---------- dane przykładowe ----------
/** Chwila „dzień + plusDni, godzina” w strefie firmy, jako ISO. */
function kiedy(plusDni: number, godz = 9, min = 0) {
  const d = new Date(Date.now() + plusDni * 864e5);
  const dzien = d.toLocaleDateString('sv-SE', { timeZone: STREFA });
  const probny = new Date(`${dzien}T${String(godz).padStart(2, '0')}:${String(min).padStart(2, '0')}:00Z`);
  const off = Number(new Intl.DateTimeFormat('en-US', { timeZone: STREFA, timeZoneName: 'shortOffset' }).formatToParts(probny).find(p => p.type === 'timeZoneName')?.value.replace('GMT', '') || 0);
  return new Date(probny.getTime() - off * 36e5).toISOString();
}

const p = (pom: string, produkt: string, tkanina: string | null, s: number, w: number, ilosc = 1, dodatki: string[] = []): Pozycja =>
  ({ pomieszczenie: pom, produkt, tkanina, szer_cm: s, wys_cm: w, ilosc, dodatki, uwagi: null, cena_reczna: null });

interface Seed { kto: string; tel: string; adres: string; etap: string; zmiana: number; pomiar?: [number, number]; montaz?: [number, number]; oferta?: { status: string; dni: number; poz: Pozycja[] }; tytul: string }
const DANE: Seed[] = [
  { kto: 'Anna Nowak', tel: '601 234 567', adres: 'ul. Słoneczna 12, Kraków', etap: 'pomiar', zmiana: -2, pomiar: [0, 15], tytul: 'Rolety do salonu i sypialni' },
  { kto: 'Maria Wiśniewska', tel: '602 345 678', adres: 'os. Zielone 4/17, Kraków', etap: 'pomiar', zmiana: -1, pomiar: [1, 10], tytul: 'Plisy do kuchni' },
  { kto: 'Piotr Zieliński', tel: '603 456 789', adres: 'ul. Długa 7, Wieliczka', etap: 'zapytanie', zmiana: -2, tytul: 'Dzień-noc, 4 okna' },
  { kto: 'Tomasz Lewandowski', tel: '604 567 890', adres: 'ul. Polna 3, Skawina', etap: 'wycena', zmiana: -4, tytul: 'Rolety w kasecie',
    oferta: { status: 'wyslana', dni: -4, poz: [p('salon', 'RMK', 'LEN-SZ', 140, 160, 2), p('gabinet', 'RMK', 'BLK-GR', 90, 140)] } },
  { kto: 'Katarzyna Wójcik', tel: '605 678 901', adres: 'ul. Lipowa 21, Kraków', etap: 'zaakceptowana', zmiana: -3, tytul: 'Dzień-noc salon + plisy',
    oferta: { status: 'przyjeta', dni: -5, poz: [p('salon', 'DNK', 'DN-BA', 120, 150, 2), p('kuchnia', 'PLI', 'PL-BI', 80, 120)] } },
  { kto: 'Marek Kamiński', tel: '606 789 012', adres: 'ul. Krótka 2, Kraków', etap: 'produkcja', zmiana: -1, tytul: 'Rolety z silnikiem',
    oferta: { status: 'przyjeta', dni: -9, poz: [p('sypialnia', 'RMK', 'TER-AN', 110, 150, 1, ['silnik']), p('pokój dziecka', 'RMK', 'MEL-BI', 90, 140)] } },
  { kto: 'Ewa Dąbrowska', tel: '607 890 123', adres: 'ul. Ogrodowa 9, Niepołomice', etap: 'gotowe_do_montazu', zmiana: -2, montaz: [0, 13], tytul: 'Plisy, 3 okna',
    oferta: { status: 'przyjeta', dni: -14, poz: [p('salon', 'PLI', 'PL-PE', 70, 140, 3)] } },
  { kto: 'Jan Mazur', tel: '608 901 234', adres: 'ul. Kwiatowa 5, Kraków', etap: 'gotowe_do_montazu', zmiana: -3, tytul: 'Żaluzje do biura',
    oferta: { status: 'przyjeta', dni: -16, poz: [p('biuro', 'ZAL25', null, 100, 130, 4)] } },
  { kto: 'Zofia Krawczyk', tel: '609 012 345', adres: 'ul. Wiejska 14, Zabierzów', etap: 'zamontowane', zmiana: -6, montaz: [-6, 9], tytul: 'Moskitiery',
    oferta: { status: 'przyjeta', dni: -25, poz: [p('sypialnia', 'MOS', null, 60, 120, 2)] } },
];

async function wgrajDane(orgId: string) {
  await wgrajPrzykladowyCennik(orgId, 'demo');
  const k = await wczytajKatalog(orgId);
  const s = await getSettings(pool, orgId);
  const [szef] = await q<{ id: string }>(`select id from users where org_id = $1 and role = 'wlasciciel' order by created_at limit 1`, [orgId]);
  const [monter] = await q<{ id: string }>(`select id from users where org_id = $1 and role = 'monter' order by created_at limit 1`, [orgId]);
  await tx(async (c: Tx) => {
    let nrZ = 0, nrO = 0;
    for (const d of DANE) {
      const { rows: [kl] } = await c.query(`insert into clients (org_id, name, phone, phone_norm, address, created_by, created_at) values ($1,$2,$3,$4,$5,'demo',$6) returning id`,
        [orgId, d.kto, d.tel, telNorm(d.tel), d.adres, kiedy(d.zmiana - 3)]);
      const { rows: [z] } = await c.query(`insert into orders (org_id, nr, client_id, title, address, stage, stage_changed_at, created_by, created_at, pomiar_at, pomiar_user, montaz_at, montaz_user)
          values ($1,$2,$3,$4,$5,$6,$7,'demo',$8,$9,$10,$11,$12) returning id`,
        [orgId, ++nrZ, kl.id, d.tytul, d.adres, d.etap, kiedy(d.zmiana, 9), kiedy(d.zmiana - 3),
          d.pomiar ? kiedy(d.pomiar[0], d.pomiar[1]) : null, d.pomiar ? szef?.id ?? null : null,
          d.montaz ? kiedy(d.montaz[0], d.montaz[1]) : null, d.montaz ? monter?.id ?? null : null]);
      if (d.oferta) {
        const o = { pozycje: d.oferta.poz, montaz: true, rabat_pct: 0, vat_pct: Number(s.vat_pct), klient: { imie_nazwisko: d.kto, telefon: d.tel, adres: d.adres } };
        const wyl = policzOferte(k, o);
        wyl.gwarancje = dobierzGwarancje(wyl, s.gwarancje);
        await c.query(`insert into offers (org_id, nr, status, order_id, client_id, klient, pozycje, montaz, rabat_pct, vat_pct, wyliczenie, created_by, created_at, approved_by, approved_at, status_at)
            values ($1,$2,$3,$4,$5,$6,$7,true,0,$8,$9,'demo',$10,'demo',$10,$11)`,
          [orgId, ++nrO, d.oferta.status, z.id, kl.id, JSON.stringify(o.klient), JSON.stringify(o.pozycje), o.vat_pct, JSON.stringify(wyl), kiedy(d.oferta.dni, 18), kiedy(d.oferta.dni + (d.oferta.status === 'przyjeta' ? 1 : 0), 11)]);
      }
    }
    await c.query(`insert into tasks (org_id, title, note, day, starts_at, source, created_by) values
        ($1, 'Zadzwonić do hurtowni po prowadnice', 'Brakuje prowadnic do kasety 160 cm.', $2::date, $3, 'panel', 'demo'),
        ($1, 'Odebrać tkaniny z magazynu', '', $2::date, null, 'panel', 'demo')`,
      [orgId, dzis(), kiedy(0, 11)]);
  });
  await syncAutoTasks(orgId);   // przypomnienia od razu (zadzwoń po ofercie, zamów materiał, umów montaż…)
}
