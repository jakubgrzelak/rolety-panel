import { handle, json } from '@/lib/api.ts';
import { currentUser, przelaczFirme } from '@/lib/auth.ts';
import * as svc from '@/lib/service.ts';
import { zdecyduj, zatwierdzSzkic, odrzucSzkic } from '@/lib/asystent.ts';
import * as rol from '@/lib/rolety.ts';
import { ofertaZSzybkiej } from '@/lib/szybka.ts';
import * as cen from '@/lib/cennik.ts';
import { GRUPY, PRZYPADKI, sprawdzJeden } from '@/lib/sprawdzian.ts';
import { tekstDlaKlienta } from '@/lib/oferta-pdf.ts';
import { pool } from '@/lib/db.ts';
import * as dok from '@/lib/dokumentacja.ts';
import { przypiszZPanelu } from '@/lib/dokumentacja-bot.ts';
import * as demo from '@/lib/demo.ts';
import { coZniknie, usunNaStale, usunSzybka } from '@/lib/usuwanie.ts';

export const maxDuration = 90;   // sprawdzian bota: jedno wywołanie AI ze zdjęciem

// Akcje z panelu. Tylko JSON (formularz z obcej strony nie przejdzie), tylko zalogowany, tylko jego firma.
// Nowa funkcja = nowy case + funkcja w lib/service.ts.
export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  return handle(async () => {
    const u = await currentUser();
    if (!u) return json({ blad: 'Zaloguj się.' }, 401);
    if (!(req.headers.get('content-type') ?? '').includes('application/json')) return json({ blad: 'Zły format.' }, 415);
    const b = await req.json();
    const { action } = await ctx.params;
    if (action === 'firma-przelacz') {
      if (!(await przelaczFirme(u.id, String(b.org_id)))) throw new svc.UserError('Nie masz dostępu do tej firmy.');
      return json({ ok: true });
    }
    // karta otwarta jeszcze na poprzedniej firmie nie może nic zapisać w nowej
    const firma = req.headers.get('x-firma');
    if (firma && firma !== u.org_id) return json({ blad: 'W innej karcie przełączono firmę. Odśwież stronę.', inna_firma: true }, 409);
    const org = u.org_id, who = u.email;
    const owner = () => { if (u.role !== 'wlasciciel') throw new svc.UserError('Tylko właściciel może to zmienić.'); };
    // zakład: produkcja → gotowe do montażu; monter: termin montażu, „zamontowane” i cofnięcie tej pomyłki, zdjęcie do zlecenia. Nic więcej.
    if (svc.ograniczona(u.role)) {
      const ok = action === 'zlecenie-karta' || (action === 'zadanie-odhacz' && await svc.czyMojeZadanie(org, String(b.id), u.id, u.role)) || (u.role === 'zaklad'
        ? action === 'zlecenie-etap' && ['produkcja', 'gotowe_do_montazu'].includes(b.stage)
        : (action === 'zlecenie-etap' && ['zamontowane', 'gotowe_do_montazu'].includes(b.stage)) || (action === 'zlecenie-termin' && b.rodzaj === 'montaz')
        || (action === 'dok-dodaj' && (!b.wpis_id || await dok.czyMojWpis(org, who, String(b.wpis_id)))));
      if (!ok) return json({ blad: 'Brak uprawnień do tej zmiany.' }, 403);
    }
    // sprawdzian bota i firma demo: tylko w firmach testowych (settings.narzedzia_test)
    if (/^(bot-test|demo-)/.test(action) && !(await svc.getSettings(pool, org)).narzedzia_test) return json({ blad: 'Ta funkcja jest wyłączona w tej firmie.' }, 403);
    switch (action) {
      case 'zadanie': return json({ ok: true, id: await svc.saveTask(org, who, b) });
      case 'zadania-wszystkie': return json(await svc.listTasksWszystkie(org));
      case 'zadania-dla': return json(await svc.zadaniaDla(org, { order_id: b.order_id ? String(b.order_id) : undefined, offer_id: b.offer_id ? String(b.offer_id) : undefined }));
      case 'zadanie-odhacz': await svc.setTaskDone(org, who, String(b.id), !!b.done); break;
      case 'zadanie-usun': await svc.deleteTask(org, who, String(b.id)); break;
      case 'propozycja': return json({ ok: true, ...(await zdecyduj(org, who, u.id, String(b.id), !!b.zatwierdz)) });
      case 'alert-widziane': return json({ ok: true, ...(await svc.seeAlerts(org, who, b.id)) });
      case 'telegram-kod': if (u.role !== 'wlasciciel' && u.role !== 'biuro') throw new svc.UserError('Bot jest na razie dla właściciela i biura.'); return json(await svc.createTelegramCode(org, u.id, who));
      case 'telegram-tutaj': if (u.role !== 'wlasciciel' && u.role !== 'biuro') throw new svc.UserError('Bot jest na razie dla właściciela i biura.'); await svc.telegramTutaj(org, u.id, who); break;
      case 'telegram-odlacz': owner(); await svc.unlinkTelegram(org, who, String(b.chat_id)); break;
      case 'ustawienia': owner(); await svc.saveSettings(org, who, b); break;
      case 'zespol-dodaj': owner(); return json({ ok: true, ...(await svc.addMember(org, who, b)) });
      case 'zespol-rola': owner(); await svc.setMemberRole(org, who, u.id, b.id, b.role); break;
      case 'zespol-link': owner(); return json({ ok: true, ...(await svc.newMemberLink(org, who, b.id)) });
      case 'zespol-usun': owner(); await svc.removeMember(org, who, u.id, b.id); break;
      case 'bot-test-lista': owner(); return json(GRUPY.flatMap(g => PRZYPADKI.filter(p => p.grupa === g)).map(({ id, grupa, tytul, opis, rodzaj, tekst, zdjecie }) => ({ id, grupa, tytul, opis, rodzaj, tekst, zdjecie: !!zdjecie })));
      case 'bot-test': owner(); return json(await sprawdzJeden(org, String(b.id), undefined, b.model ? String(b.model) : undefined));
      case 'demo-stan': owner(); return json(await demo.stanDemo(org, u.id));
      case 'demo-utworz': owner(); return json(await demo.utworzDemo(org, who));
      case 'demo-haslo': owner(); return json(await demo.noweHasloDemo(org, who));
      case 'demo-reset': owner(); await demo.resetDemo(org, who); break;
      case 'demo-telegram': owner(); await demo.telegramDemo(org, u.id, who, !!b.naDemo); break;
      // oferty
      case 'oferta-nowa': return json({ ok: true, id: await rol.nowaOferta(org, who, u.id, b) });
      case 'oferta-z-szybkiej': return json({ ok: true, id: (await ofertaZSzybkiej(org, who, u.id, String(b.id))).id });
      case 'oferta-korekta': return json({ ok: true, id: await rol.korektaOferty(org, who, u.id, String(b.id)) });
      case 'oferta-zapisz': return json({ ok: true, wyliczenie: await rol.zapiszOferte(org, who, b) });
      case 'oferta-zatwierdz': return json({ ok: true, ...(await zatwierdzSzkic(org, who, String(b.id))) });
      case 'oferta-odrzuc': await odrzucSzkic(org, who, String(b.id)); break;
      case 'oferta-status': await rol.ustawStatusOferty(org, who, String(b.id), String(b.status)); break;
      case 'oferta-tekst': {
        const o = await rol.pobierzOferte(org, String(b.id));
        if (!o || !o.nr) throw new svc.UserError('Najpierw zatwierdź ofertę.');
        return json({ tekst: tekstDlaKlienta(o, o.wyliczenie, await svc.getSettings(pool, org)) });
      }
      // zlecenia i klienci
      case 'zlecenie-nowe': return json({ ok: true, ...(await rol.dodajZlecenie(org, who, b)) });
      case 'zlecenie-etap':
        if (u.role === 'monter' && b.stage === 'gotowe_do_montazu') { await rol.cofnijMontaz(org, who, String(b.id)); break; }
        await rol.ustawEtap(org, who, String(b.id), String(b.stage)); break;
      case 'zlecenie-karta': {
        const k = await rol.kartaZlecenia(org, String(b.id), !svc.ograniczona(u.role));
        // zakład i monter nie widzą kwot w historii
        if (svc.ograniczona(u.role)) k.historia = k.historia.filter((h: any) => !/ofert/i.test(h.action)).map((h: any) => ({ ...h, details: null }));
        return json(k);
      }
      case 'dok-dodaj': return json({ ok: true, id: await dok.dodajZPanelu(org, who, svc.ograniczona(u.role) ? { ...b, z_cenami: false } : b) });
      case 'dok-usun': await dok.usunWpis(org, who, String(b.id)); break;
      case 'dok-ceny': await dok.ustawCeny(org, who, String(b.id), !!b.z_cenami); break;
      case 'pomiar-ceny': await dok.ustawCenyPomiaru(org, who, String(b.order_id), !!b.z_cenami); break;
      case 'dok-przypisz': if (!(await przypiszZPanelu(org, who, String(b.id), String(b.order_id)))) throw new svc.UserError('To już zapisane albo pominięte.'); break;
      case 'zlecenie-termin': await rol.ustawTermin(org, who, String(b.id), String(b.rodzaj), b.at || null, b.user_id || null); break;
      case 'zlecenie-zapisz': await rol.zapiszZlecenie(org, who, b); break;
      case 'klient-zapisz': return json({ ok: true, id: await rol.zapiszKlienta(org, who, b) });
      case 'klient-karta': return json(await rol.kartaKlienta(org, String(b.id)));
      case 'klient-szukaj': return json(await rol.szukajKlientow(org, String(b.q ?? '')));
      // usuwanie na stałe (tylko właściciel; szybką wycenę może skasować też biuro)
      case 'usun-podglad': owner(); return json(await coZniknie(org, b.rodzaj, String(b.id)));
      case 'usun': owner(); await usunNaStale(org, who, b.rodzaj, String(b.id)); break;
      case 'szybka-usun': await usunSzybka(org, who, String(b.id)); break;
      // cennik
      case 'cennik-siatka': return json(await cen.siatkaProduktu(org, String(b.product_id)));
      case 'cennik-cena': await cen.ustawCeneReczna(org, who, String(b.id), b.cena); break;
      case 'cennik-ustaw': owner(); await cen.ustawCennik(org, who, String(b.id), b); break;
      case 'cennik-dodatek': owner(); await cen.ustawDodatek(org, who, String(b.id), b.wartosc); break;
      case 'cennik-dostawcy': owner(); return json({ ok: true, id: await cen.wgrajCennikDostawcy(org, who, String(b.plik)) });
      case 'cennik-przyklad': owner(); return json({ ok: true, id: await cen.wgrajPrzykladowyCennik(org, who) });
      default: return json({ blad: 'Nieznana akcja.' }, 404);
    }
    return json({ ok: true });
  });
}
