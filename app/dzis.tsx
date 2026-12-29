'use client';
// „Dziś”: pierwsza zakładka, inna dla każdej roli.
// Właściciel: najpierw pomiary (to on jeździ), potem reszta. Biuro: wszystko. Zakład: produkcja. Monter: montaże.
import { useState } from 'react';
import { useZmienEtap, Btn, TZ, dzis, godz, useP, ETAP_PL, STATUS_OFERTY, nrOferty, zl as zlote, type Data, type Oferta, type Zlecenie } from './ui.tsx';

const dzien = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TZ });
const jutro = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toLocaleDateString('sv-SE', { timeZone: TZ }); };
const wczoraj = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toLocaleDateString('sv-SE', { timeZone: TZ }); };
const zaTydzien = () => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toLocaleDateString('sv-SE', { timeZone: TZ }); };
const krotko = (iso: string) => {
  const d = dzien(iso);
  const kiedyDzien = d === dzis() ? 'dziś' : d === jutro() ? 'jutro' : new Date(iso).toLocaleDateString('pl-PL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: '2-digit' });
  return `${kiedyDzien} ${godz(iso)}`;
};
/** wartość dla <input type="datetime-local"> w czasie polskim */
const doInput = (iso: string | null) => iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T') : '';

/** Termin pomiaru / montażu: data z godziną i osoba. */
export function TerminEdit({ z, rodzaj, d, onDone }: { z: Zlecenie; rodzaj: 'pomiar' | 'montaz'; d: Data; onDone?: () => void }) {
  const { act } = useP();
  const at = rodzaj === 'pomiar' ? z.pomiar_at : z.montaz_at;
  const kto = rodzaj === 'pomiar' ? z.pomiar_user : z.montaz_user;
  const ludzie = d.ludzie.filter(l => rodzaj === 'pomiar' ? ['wlasciciel', 'biuro'].includes(l.role) : ['monter', 'wlasciciel'].includes(l.role));
  const domyslny = ludzie.find(l => l.id === d.user.id)?.id ?? ludzie[0]?.id ?? '';
  const [v, setV] = useState({ at: doInput(at), user: kto ?? domyslny });
  const k = `t${rodzaj}${z.id}`;
  return <div className="termin">
    <input className="in sm" type="datetime-local" value={v.at} onChange={e => setV({ ...v, at: e.target.value })} aria-label={rodzaj === 'pomiar' ? 'Termin pomiaru' : 'Termin montażu'} />
    {ludzie.length > 1 && <select className="in sm auto" value={v.user} onChange={e => setV({ ...v, user: e.target.value })} aria-label="Kto">
      {ludzie.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}
    <Btn k={k} cls="pri sm" disabled={!v.at} onClick={async () => {
      if (await act(k, 'zlecenie-termin', { id: z.id, rodzaj, at: new Date(v.at).toISOString(), user_id: v.user || null }, { ok: rodzaj === 'pomiar' ? 'Pomiar umówiony' : 'Montaż umówiony' })) onDone?.();
    }}>Zapisz</Btn>
  </div>;
}

function Wiersz({ z, kiedy, children, pozycje }: { z: Zlecenie; kiedy?: string | null; children?: React.ReactNode; pozycje?: boolean }) {
  const { go } = useP();
  return <li className="dz-row">
    {kiedy !== undefined && <span className={'when' + (kiedy && dzien(kiedy) < dzis() ? ' late' : '')}>{kiedy ? krotko(kiedy) : '—'}</span>}
    <div className="grow">
      <button className="lnk" onClick={() => go('zlecenia', z.id)}><b>{z.client_name ?? 'Klient'}</b></button>
      <span className="meta"> · nr {z.nr}{z.title ? ` · ${z.title}` : ''}</span>
      <div className="kv">
        {z.client_phone && <a href={`tel:${z.client_phone}`}>📞 {z.client_phone}</a>}
        {z.address && <a href={`https://maps.google.com/?q=${encodeURIComponent(z.address)}`} target="_blank" rel="noreferrer">📍 {z.address}</a>}
      </div>
      {pozycje && z.pozycje.length > 0 && <ul className="poz">{z.pozycje.map((p, i) => <li key={i}><b>{p.ilosc}×</b> {p.nazwa}{p.opis.includes(',') ? ' – ' + p.opis.replace(/^[^,]+, ?/, '') : ''}{p.dodatki.length ? `, ${p.dodatki.join(', ').toLowerCase()}` : ''}</li>)}</ul>}
      {children}
    </div>
  </li>;
}

/** Oferta w „Dziś”: klient, zlecenie, kwota; klik otwiera ofertę. */
function WierszOferty({ o, d }: { o: Oferta; d: Data }) {
  const { go } = useP();
  const z = o.order_id ? d.zlecenia.find(x => x.id === o.order_id) : null;
  return <li className="dz-row">
    <div className="grow">
      <button className="lnk" onClick={() => go('oferty', o.id)}><b>{o.klient?.imie_nazwisko || z?.client_name || 'Klient nieznany'}</b></button>
      <span className="meta"> · {o.nr ? `oferta ${nrOferty(o)}` : 'szkic'}{z ? ` · zlecenie nr ${z.nr}` : ''}{o.z_telegrama ? ' · z Telegrama' : ''}</span>
      <div className="kv">
        <span>{o.wyliczenie?.pozycje?.length ? `${o.wyliczenie.pozycje.length} poz.` : 'bez pozycji'}{o.wyliczenie?.brutto ? ` · ${zlote(o.wyliczenie.brutto, false)}` : ''}</span>
        {o.status === 'szkic' && o.pytanie && <span className="meta">❓ {o.pytanie}</span>}
      </div>
      <div className="row mt6"><button className="btn sm pri" onClick={() => go('oferty', o.id)}>{o.status === 'szkic' ? 'Dokończ' : 'Otwórz'}</button>
        {o.status !== 'szkic' && <span className={'pill os-' + o.status}>{STATUS_OFERTY[o.status]}</span>}</div>
    </div>
  </li>;
}

/** Szybkie wyceny bez danych klienta: do odszukania, gdy ktoś wróci. Nic tu nie czeka na szefa, więc spokojny wygląd, bez licznika w nagłówku panelu. */
function SzybkieWyceny({ d }: { d: Data }) {
  const { act, go } = useP();
  const [wszystkie, setWszystkie] = useState(false);
  const lista = wszystkie ? d.szybkie : d.szybkie.slice(0, 3);
  const data = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { timeZone: TZ, day: '2-digit', month: '2-digit' });
  const kiedyBylo = (iso: string) => dzien(iso) === dzis() ? `dziś ${godz(iso)}` : dzien(iso) === wczoraj() ? `wczoraj ${godz(iso)}` : data(iso);
  return <Sekcja tytul="Szybkie wyceny" n={d.szybkie.length}>
    {lista.map(s => <li key={s.id} className="dz-row sw">
      <div className="grow">
        {s.opis.map((o, i) => <div key={i}><b>{o.tytul}</b>{o.szczegoly && <div className="meta">{o.szczegoly}</div>}</div>)}
        <div className="meta">{kiedyBylo(s.wyceniona_at)}, zniknie {data(s.zniknie_at)}</div>
      </div>
      <b className="sw-kwota">{zlote(s.brutto, false)}</b>
      <Btn k={'sw' + s.id} cls="sm" onClick={async () => { const r = await act('sw' + s.id, 'oferta-z-szybkiej', { id: s.id }); if (r?.id) go('oferty', r.id); }}>Zrób ofertę</Btn>
    </li>)}
    {d.szybkie.length > 3 && <li className="sw-wiecej"><button className="lnk" aria-expanded={wszystkie} onClick={() => setWszystkie(!wszystkie)}>{wszystkie ? 'Pokaż mniej' : `Pokaż wszystkie (${d.szybkie.length})`}</button></li>}
  </Sekcja>;
}

function Sekcja({ tytul, n, pusto, children, akcent }: { tytul: string; n: number; pusto?: string; children: React.ReactNode; akcent?: string }) {
  if (!n && !pusto) return null;
  return <section className={'card pad dz-sec' + (akcent ? ' ' + akcent : '')}>
    <h3 className="h">{tytul}{n > 0 && <span className="ccount">{n}</span>}</h3>
    {n ? <ul className="dz-list">{children}</ul> : <p className="meta">{pusto}</p>}
  </section>;
}

export function Dzis({ d, zadania }: { d: Data; zadania: React.ReactNode }) {
  const { act, go } = useP();
  const zmienEtap = useZmienEtap();
  const [edyt, setEdyt] = useState<string | null>(null);
  const rola = d.user.role, ja = d.user.id;
  const wszystko = rola === 'biuro' || rola === 'wlasciciel';
  const dzisiaj = dzis(), tydz = zaTydzien();
  const zl = d.zlecenia;
  const po = (k: 'pomiar_at' | 'montaz_at') => (a: Zlecenie, b: Zlecenie) => +new Date(a[k]!) - +new Date(b[k]!);
  const moje = (u: string | null) => rola === 'biuro' || !u || u === ja;

  // pomiary
  const pomiary = zl.filter(z => z.pomiar_at && ['zapytanie', 'pomiar'].includes(z.stage) && moje(z.pomiar_user) && !(z.oferty?.length)).sort(po('pomiar_at'));
  const pomiaryDzis = pomiary.filter(z => dzien(z.pomiar_at!) === dzisiaj);
  const pomiaryDalej = pomiary.filter(z => dzien(z.pomiar_at!) > dzisiaj && dzien(z.pomiar_at!) <= tydz);
  const doWyceny = pomiary.filter(z => dzien(z.pomiar_at!) < dzisiaj);
  const bezTerminu = zl.filter(z => z.stage === 'zapytanie' && !z.pomiar_at);
  // montaże
  const montaze = zl.filter(z => z.montaz_at && z.stage !== 'zamontowane' && z.stage !== 'anulowane' && (rola !== 'monter' || moje(z.montaz_user))).sort(po('montaz_at'));
  const montazeDzis = montaze.filter(z => dzien(z.montaz_at!) <= dzisiaj);
  const montazeDalej = montaze.filter(z => dzien(z.montaz_at!) > dzisiaj && dzien(z.montaz_at!) <= tydz);
  const zamontowaneDzis = zl.filter(z => z.stage === 'zamontowane' && dzien(z.stage_changed_at) === dzisiaj && (rola !== 'monter' || moje(z.montaz_user)));
  const doUmowienia = zl.filter(z => z.stage === 'gotowe_do_montazu' && !z.montaz_at);
  // materiał: oferta przyjęta, trzeba zamówić u dostawcy
  const doZamowienia = zl.filter(z => z.stage === 'zaakceptowana').sort((a, b) => +new Date(a.stage_changed_at) - +new Date(b.stage_changed_at));
  // produkcja
  const produkcja = zl.filter(z => ['material_zamowiony', 'produkcja'].includes(z.stage)).sort((a, b) => a.stage === b.stage ? +new Date(a.stage_changed_at) - +new Date(b.stage_changed_at) : a.stage === 'produkcja' ? -1 : 1);

  const zrobOferte = async (z: Zlecenie) => { const r = await act('of' + z.id, 'oferta-nowa', { client_id: z.client_id, order_id: z.id }); if (r?.id) go('oferty', r.id); };
  const termin = (z: Zlecenie, rodzaj: 'pomiar' | 'montaz', etykieta: string) => edyt === rodzaj + z.id
    ? <TerminEdit z={z} rodzaj={rodzaj} d={d} onDone={() => setEdyt(null)} />
    : <button className="btn xs" onClick={() => setEdyt(rodzaj + z.id)}>{etykieta}</button>;
  const etap = (z: Zlecenie, stage: string, label: string, cls = '') =>
    <Btn k={'e' + stage + z.id} cls={'sm ' + cls} onClick={() => zmienEtap(z, stage, 'e' + stage + z.id)}>{label}</Btn>;

  const sPomiary = wszystko && <>
    <Sekcja tytul="Pomiary dziś" n={pomiaryDzis.length} pusto="Na dziś nie ma umówionych pomiarów." akcent="a-pomiar">
      {pomiaryDzis.map(z => <Wiersz key={z.id} z={z} kiedy={z.pomiar_at}><div className="row mt6">
        <Btn k={'of' + z.id} cls="pri sm" onClick={() => zrobOferte(z)}>Zrób ofertę</Btn>{termin(z, 'pomiar', 'Przełóż')}</div></Wiersz>)}
    </Sekcja>
    <Sekcja tytul="Do wyceny po pomiarze" n={doWyceny.length} akcent="a-warn">
      {doWyceny.map(z => <Wiersz key={z.id} z={z} kiedy={z.pomiar_at}><div className="row mt6">
        <Btn k={'of' + z.id} cls="pri sm" onClick={() => zrobOferte(z)}>Zrób ofertę</Btn><span className="meta">albo wyślij wymiary botowi</span></div></Wiersz>)}
    </Sekcja>
    <Sekcja tytul="Zapytania bez terminu pomiaru" n={bezTerminu.length} akcent="a-warn">
      {bezTerminu.map(z => <Wiersz key={z.id} z={z}>{termin(z, 'pomiar', 'Umów pomiar')}</Wiersz>)}
    </Sekcja>
    <Sekcja tytul="Najbliższe pomiary (7 dni)" n={pomiaryDalej.length}>
      {pomiaryDalej.map(z => <Wiersz key={z.id} z={z} kiedy={z.pomiar_at}>{termin(z, 'pomiar', 'Przełóż')}</Wiersz>)}
    </Sekcja>
  </>;

  const sMontaze = (rola === 'monter' || wszystko) && <>
    <Sekcja tytul="Montaże dziś" n={montazeDzis.length} pusto={rola === 'monter' ? 'Na dziś nie ma montaży.' : undefined} akcent="a-montaz">
      {montazeDzis.map(z => <Wiersz key={z.id} z={z} kiedy={z.montaz_at} pozycje><div className="row mt6">
        {z.stage === 'gotowe_do_montazu' ? etap(z, 'zamontowane', '✓ Zamontowane', 'pri') : <span className="pill">{ETAP_PL[z.stage]}</span>}{termin(z, 'montaz', 'Przełóż')}</div></Wiersz>)}
    </Sekcja>
    <Sekcja tytul="Gotowe – do umówienia montażu" n={doUmowienia.length} akcent="a-warn">
      {doUmowienia.map(z => <Wiersz key={z.id} z={z} pozycje={rola === 'monter'}>{termin(z, 'montaz', 'Umów montaż')}</Wiersz>)}
    </Sekcja>
    <Sekcja tytul="Najbliższe montaże (7 dni)" n={montazeDalej.length}>
      {montazeDalej.map(z => <Wiersz key={z.id} z={z} kiedy={z.montaz_at} pozycje={rola === 'monter'}>{termin(z, 'montaz', 'Przełóż')}</Wiersz>)}
    </Sekcja>
    <Sekcja tytul="Zamontowane dziś" n={zamontowaneDzis.length}>
      {zamontowaneDzis.map(z => <Wiersz key={z.id} z={z}><div className="row mt6">{etap(z, 'gotowe_do_montazu', 'Cofnij, to pomyłka')}</div></Wiersz>)}
    </Sekcja>
  </>;

  const szkice = d.oferty.filter(o => o.status === 'szkic');
  const doWyslania = d.oferty.filter(o => o.status === 'gotowa');
  const sOferty = wszystko && <>
    <Sekcja tytul="Szkice ofert" n={szkice.length} akcent="a-warn">{szkice.map(o => <WierszOferty key={o.id} o={o} d={d} />)}</Sekcja>
    <Sekcja tytul="Oferty do wysłania klientowi" n={doWyslania.length}>{doWyslania.map(o => <WierszOferty key={o.id} o={o} d={d} />)}</Sekcja>
    <SzybkieWyceny d={d} />
  </>;

  const sMaterial = wszystko && <Sekcja tytul="Do zamówienia materiału" n={doZamowienia.length} akcent="a-warn">
    {doZamowienia.map(z => <Wiersz key={z.id} z={z} pozycje><div className="row mt6">
      {etap(z, 'material_zamowiony', '✓ Materiał zamówiony', 'pri')}
      <span className="meta">przyjęta {new Date(z.stage_changed_at).toLocaleDateString('pl-PL', { timeZone: TZ, day: 'numeric', month: 'numeric' })}</span></div></Wiersz>)}
  </Sekcja>;

  const sProdukcja = (rola === 'zaklad' || wszystko) && <Sekcja tytul="Produkcja" n={produkcja.length} pusto={rola === 'zaklad' ? 'Nic nie czeka na produkcję.' : undefined}>
    {produkcja.map(z => <Wiersz key={z.id} z={z} pozycje={rola === 'zaklad'}><div className="row mt6">
      <span className={'pill stsel st-' + z.stage}>{ETAP_PL[z.stage]}</span>
      {z.stage === 'material_zamowiony' && etap(z, 'produkcja', 'Zaczynamy produkcję')}
      {etap(z, 'gotowe_do_montazu', '✓ Gotowe do montażu', 'pri')}</div></Wiersz>)}
  </Sekcja>;

  return <div className="dz">
    <div className="row between dz-top"><h2 className="mt0">Dziś</h2>
      <span className="meta">{new Date().toLocaleDateString('pl-PL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
    {rola === 'zaklad' ? <>{zadania}{sProdukcja}</> : rola === 'monter' ? <>{zadania}{sMontaze}</> : rola === 'wlasciciel' ? <>{sPomiary}{sOferty}{zadania}{sMaterial}{sMontaze}{sProdukcja}</> : <>{zadania}{sPomiary}{sOferty}{sMaterial}{sMontaze}{sProdukcja}</>}
  </div>;
}
