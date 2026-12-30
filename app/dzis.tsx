'use client';
// „Dziś”: pierwszy ekran, inny dla każdej roli.
// Szef i biuro: lista „Do zrobienia” (jedna osoba, jedno zdanie, jeden przycisk), wyjazdy, zadania; reszta zwinięta. Zakład: produkcja. Monter: montaże.
import { useState } from 'react';
import { useZmienEtap, Btn, TZ, godz, useP, ETAP_PL, zl as zlote, type Data, type Oferta, type Task, type Zlecenie } from './ui.tsx';
import { Ikona } from './ikony.tsx';
import { Dokumentacja } from './dokumentacja.tsx';
import { dniTemu, doZrobienia, dzien, dzienPlus, imie, wyjazdy, zadaniaBezPowtorek, type Krok, type Wyjazd } from '../lib/dzis.ts';

const krotko = (iso: string) => {
  const d = dzien(iso);
  return `${d === dzienPlus(0) ? 'dziś' : d === dzienPlus(1) ? 'jutro' : new Date(iso).toLocaleDateString('pl-PL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: '2-digit' })} ${godz(iso)}`;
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

const mapa = (adres: string) => `https://maps.google.com/?q=${encodeURIComponent(adres)}`;
const dataPl = () => { const t = new Date().toLocaleDateString('pl-PL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }); return t[0].toUpperCase() + t.slice(1); };
/** Powitanie z imieniem i data: na telefonie w nagłówku panelu, na komputerze nad listą. */
export function Powitanie({ d, test }: { d: Data; test?: boolean }) {
  const kto = imie(d.user.name), hej = ['zaklad', 'monter'].includes(d.user.role) ? 'Cześć' : 'Dzień dobry';
  return <><h1>{hej}{kto ? `, ${kto}` : ''}</h1><p>{dataPl()}{test && d.settings.test_mode && <span className="tag">test</span>}</p></>;
}

/** Na telefonie „Zadzwoń”, na komputerze sam numer (stamtąd i tak nikt nie dzwoni kliknięciem). */
export const Zadzwon = ({ tel, cls = '' }: { tel: string; cls?: string }) => <a className={'btn duzy ' + cls} href={`tel:${tel}`} aria-label={`Zadzwoń: ${tel}`}><Ikona n="tel" s={20} /><span className="tylko-tel">Zadzwoń</span><span className="tylko-komp">{tel}</span></a>;
export const Prowadz = ({ adres }: { adres: string }) => <a className="btn duzy" href={mapa(adres)} target="_blank" rel="noreferrer"><Ikona n="mapa" s={20} />Prowadź</a>;

function Blok({ tytul, n, children }: { tytul: string; n?: number; children: React.ReactNode }) {
  return <section className="dz-blok"><h2>{tytul}{n ? <span>{n}</span> : null}</h2>{children}</section>;
}
/** Zwinięta część ekranu: widać nazwę i liczbę, treść po kliknięciu. */
export function Zwin({ tytul, n, dopisek, zawsze, children }: { tytul: string; n?: number; dopisek?: string; zawsze?: boolean; children: React.ReactNode }) {
  if (!n && !zawsze) return null;
  return <details className="card dz-zwin"><summary><span>{tytul}{dopisek && <small>{dopisek}</small>}</span><span className="ile">{n || null}<Ikona n="dalej" s={18} /></span></summary><div>{children}</div></details>;
}
const Nazwa = ({ z, o, children }: { z?: Zlecenie | null; o?: Oferta | null; children: React.ReactNode }) => {
  const { go } = useP();
  return <button className="dz-kto" onClick={() => z ? go('zlecenia', z.id) : o && go('oferty', o.id)}>{children}</button>;
};
export const Pozycje = ({ z }: { z: Pick<Zlecenie, 'pozycje'> }) => !z.pozycje.length ? null : <ul className="dz-poz">{z.pozycje.map((p, i) =>
  <li key={i}><b>{p.ilosc} × {p.nazwa}</b>{(p.opis.includes(',') || p.dodatki.length > 0) && <span>{[p.opis.includes(',') ? p.opis.replace(/^[^,]+, ?/, '') : '', p.dodatki.join(', ').toLowerCase()].filter(Boolean).join(', ')}</span>}</li>)}</ul>;

/** „Klient odpowiedział”: bierze, myśli albo rezygnuje. zadanie = przypomnienie o ciszy; „jeszcze myśli” je odhacza. */
export function OdpowiedzKlienta({ o, kto, zadanie, onDone }: { o: Pick<Oferta, 'id'>; kto: string; zadanie?: string; onDone: () => void }) {
  const { act, ask } = useP();
  const status = async (k: string, s: string, ok: string) => { if (await act(k + o.id, 'oferta-status', { id: o.id, status: s }, { ok })) onDone(); };
  return <div className="dz-form"><p>Co powiedział klient?</p><div className="dz-odp">
    <Btn k={'p' + o.id} cls="duzy" onClick={() => status('p', 'przyjeta', 'Oferta przyjęta. Teraz zamów materiał.')}>Bierze</Btn>
    {zadanie && <Btn k={'t' + zadanie} cls="duzy" onClick={async () => { if (await act('t' + zadanie, 'zadanie-odhacz', { id: zadanie, done: true }, { ok: 'Zapisane. Oferta czeka dalej.' })) onDone(); }}>Jeszcze myśli</Btn>}
    <Btn k={'n' + o.id} cls="duzy" onClick={() => ask({ title: `${kto}: oferta odrzucona?`, text: 'Oferta zostanie w historii zlecenia.', yes: 'Tak, rezygnuje', no: 'Wróć', onYes: () => status('n', 'odrzucona', 'Zapisane: klient rezygnuje') })}>Rezygnuje</Btn>
  </div></div>;
}

/** Krok zapisany przed chwilą: zostaje na swoim miejscu z „Cofnij”, dopóki ktoś nie wyjdzie z „Dziś”. */
interface Zapisany { klucz: string; indeks: number; z: Zlecenie; cofnijNa: string; tekst: string }

export function Dzis({ d, zadania, wierszZadania }: { d: Data; zadania: (lista: Task[]) => React.ReactNode; wierszZadania: (t: Task) => React.ReactNode }) {
  const { act, go } = useP();
  const zmienEtap = useZmienEtap();
  const [otw, setOtw] = useState<string | null>(null);        // wiersz z otwartym formularzem albo wyborem
  const [zapisane, setZapisane] = useState<Zapisany[]>([]);
  const [wszystkie, setWszystkie] = useState(false);
  const rola = d.user.role, ja = d.user.id;
  const zl = d.zlecenia, dzis = dzienPlus(0), tydz = dzienPlus(7);
  const jutroDo = (t: Task) => t.day > dzis && !t.done_at;
  const kto = (id: string | null) => id && id !== ja ? imie(d.ludzie.find(l => l.id === id)?.name) : '';

  const etap = async (z: Zlecenie, stage: string, klucz: string, indeks: number, tekst: string) => {
    if (await act('e' + klucz, 'zlecenie-etap', { id: z.id, stage })) setZapisane(s => [...s.filter(x => x.klucz !== klucz), { klucz, indeks, z, cofnijNa: z.stage, tekst }]);
  };
  const cofnij = async (s: Zapisany) => { if (await act('c' + s.klucz, 'zlecenie-etap', { id: s.z.id, stage: s.cofnijNa }, { ok: 'Cofnięte' })) setZapisane(x => x.filter(y => y !== s)); };
  /** Lista z wierszami zapisanymi przed chwilą wstawionymi tam, gdzie były. */
  const zZapisanymi = <T,>(lista: T[], klucz: (t: T) => string, grupa: string) => {
    const out: (T | Zapisany)[] = [...lista];
    for (const s of zapisane) if (s.klucz.startsWith(grupa) && !lista.some(t => klucz(t) === s.klucz)) out.splice(Math.min(s.indeks, out.length), 0, s);
    return out;
  };
  const zapis = (s: Zapisany) => <li key={s.klucz} className="dz-krok"><div className="tresc"><Nazwa z={s.z}>{s.z.client_name ?? `Zlecenie nr ${s.z.nr}`}</Nazwa></div>
    <div className="dz-zapis" role="status"><span><Ikona n="ok" s={20} />{s.tekst}</span><Btn k={'c' + s.klucz} cls="duzy cichy" onClick={() => cofnij(s)}>Cofnij</Btn></div></li>;

  const zrobOferte = async (z: Zlecenie) => { const r = await act('of' + z.id, 'oferta-nowa', { client_id: z.client_id, order_id: z.id }); if (r?.id) go('oferty', r.id); };
  const formularz = (z: Zlecenie, rodzaj: 'pomiar' | 'montaz') => <div className="dz-form">
    {z.client_phone && <p className="meta">Zadzwoń i ustal termin: <a href={`tel:${z.client_phone}`}><b>{z.client_phone}</b></a></p>}
    <TerminEdit z={z} rodzaj={rodzaj} d={d} onDone={() => setOtw(null)} />
  </div>;
  const przelacz = (k: string) => setOtw(otw === k ? null : k);

  // ---------- szef i biuro ----------
  const krok = (k: Krok, i: number) => {
    const { z, o } = k, cls = 'duzy ' + (i === 0 ? 'pri' : 'ton'), id = 'k' + k.klucz;
    const termin = ['umow-pomiar', 'po-pomiarze'].includes(k.rodzaj) ? 'pomiar' as const : 'montaz' as const;
    return <li key={k.klucz} className="dz-krok">
      <div className="tresc"><Nazwa z={z} o={o}>{k.kto}</Nazwa><p>{k.tekst}</p>
        {k.rodzaj === 'material' && z!.pozycje.length > 0 && <button className="dz-lnk" aria-expanded={otw === id} onClick={() => przelacz(id)}>{otw === id ? 'Ukryj listę' : 'Co zamówić?'}</button>}
        {k.rodzaj === 'odpowiedz' && k.tel && <button className="dz-lnk" aria-expanded={otw === id} onClick={() => przelacz(id)}>Klient odpowiedział</button>}
        {k.rodzaj === 'po-pomiarze' && z!.pomiar_at && z!.stage !== 'wycena' && <button className="dz-lnk" aria-expanded={otw === id} onClick={() => przelacz(id)}>Pomiaru nie było, zmień termin</button>}
        {k.rodzaj === 'montaz-zalegly' && z!.stage === 'gotowe_do_montazu' && <button className="dz-lnk" aria-expanded={otw === id} onClick={() => przelacz(id)}>Nie, zmień termin</button>}
      </div>
      <div className="akcja">
        {k.rodzaj === 'wyslij' && <button className={'btn ' + cls} onClick={() => go('oferty', o!.id)}>{o!.status === 'szkic' ? 'Sprawdź i wyślij' : 'Wyślij ofertę'}</button>}
        {k.rodzaj === 'dokoncz' && <button className={'btn ' + cls} onClick={() => go('oferty', o!.id)}>Dokończ ofertę</button>}
        {k.rodzaj === 'material' && <Btn k={'e' + k.klucz} cls={cls} onClick={() => etap(z!, 'material_zamowiony', k.klucz, i, 'Materiał zamówiony')}><Ikona n="ok" s={20} />Materiał zamówiony</Btn>}
        {k.rodzaj === 'odpowiedz' && (k.tel ? <Zadzwon tel={k.tel} cls={i === 0 ? 'pri' : 'ton'} /> : <button className={'btn ' + cls} aria-expanded={otw === id} onClick={() => przelacz(id)}>Klient odpowiedział</button>)}
        {k.rodzaj === 'rezygnacja' && <button className={'btn ' + cls} onClick={() => go('zlecenia', z!.id)}>Zdecyduj</button>}
        {k.rodzaj === 'po-pomiarze' && <Btn k={'of' + z!.id} cls={cls} onClick={() => zrobOferte(z!)}>Zrób ofertę</Btn>}
        {(k.rodzaj === 'umow-pomiar' || k.rodzaj === 'umow-montaz') && <button className={'btn ' + cls} aria-expanded={otw === id} onClick={() => przelacz(id)}>{k.rodzaj === 'umow-pomiar' ? 'Umów pomiar' : 'Umów montaż'}</button>}
        {k.rodzaj === 'montaz-zalegly' && (z!.stage === 'gotowe_do_montazu' ? <Btn k={'e' + k.klucz} cls={cls} onClick={() => zmienEtap(z!, 'zamontowane', 'e' + k.klucz)}><Ikona n="ok" s={20} />Zamontowane</Btn>
          : <button className={'btn ' + cls} aria-expanded={otw === id} onClick={() => przelacz(id)}>Zmień termin</button>)}
      </div>
      {otw === id && (k.rodzaj === 'material' ? <div className="dz-form"><Pozycje z={z!} /></div>
        : k.rodzaj === 'odpowiedz' ? <OdpowiedzKlienta o={o!} kto={k.kto} zadanie={k.zadanie} onDone={() => setOtw(null)} /> : formularz(z!, termin))}
    </li>;
  };

  const wyjazd = (w: Wyjazd, i: number) => {
    const { z } = w, id = `w${w.co}${z.id}`, inny = kto(w.user), adres = [z.address, inny && `jedzie ${inny}`].filter(Boolean).join(' · ');
    return <li key={id + i} className="dz-wyjazd"><b className={'godz' + (w.stan === 'zrobione' ? ' po' : '')}>{godz(w.at)}</b><div>
      <Nazwa z={z}>{w.co === 'pomiar' ? 'Pomiar' : 'Montaż'}: {z.client_name ?? `zlecenie nr ${z.nr}`}</Nazwa>
      {adres && <p>{adres}</p>}
      {w.stan === 'zrobione' ? <p className="dz-ok"><Ikona n="ok" s={18} />Zrobione</p> : <>
        {w.stan === 'niegotowe' && <p className="dz-uwaga">Jeszcze niegotowe: {ETAP_PL[z.stage]}</p>}
        <div className="dz-para">{z.client_phone && <Zadzwon tel={z.client_phone} />}{z.address && <Prowadz adres={z.address} />}</div>
        <div className="dz-male">{w.co === 'montaz' && w.stan === 'przed' && <button className="dz-lnk" onClick={() => zmienEtap(z, 'zamontowane')}>Już zamontowane</button>}
          <button className="dz-lnk" aria-expanded={otw === id} onClick={() => przelacz(id)}>Przełóż</button></div>
        {otw === id && formularz(z, w.co)}</>}
    </div></li>;
  };
  const prosty = (z: Zlecenie, tekst: string, akcja?: React.ReactNode) => <li key={z.id} className="dz-prosty"><div><Nazwa z={z}>{z.client_name ?? `Zlecenie nr ${z.nr}`}</Nazwa><p>{tekst}</p></div>{akcja}</li>;

  const montazy = zl.filter(z => z.montaz_at && (rola !== 'monter' || !z.montaz_user || z.montaz_user === ja));
  const najblizsze = wyjazdy(rola === 'monter' ? montazy.map(z => ({ ...z, pomiar_at: null })) : zl, dzienPlus(1), tydz);
  const sNajblizsze = (dalsze: Task[]) => <Zwin tytul="Najbliższe dni" n={najblizsze.length + dalsze.length}>
    <ul className="dz-lista">{najblizsze.map((w, i) => { const id = `n${w.co}${w.z.id}`, inny = kto(w.user); return <li key={id + i} className="dz-prosty pion"><div>
      <Nazwa z={w.z}>{krotko(w.at)}, {w.co === 'pomiar' ? 'pomiar' : 'montaż'}: {w.z.client_name ?? `nr ${w.z.nr}`}</Nazwa>
      <p>{[w.z.address, inny && `jedzie ${inny}`].filter(Boolean).join(' · ')}</p>
      <button className="dz-lnk" aria-expanded={otw === id} onClick={() => przelacz(id)}>Przełóż</button>{otw === id && formularz(w.z, w.co)}</div></li>; })}</ul>
    {dalsze.length > 0 && <ul className="zl-list">{dalsze.map(wierszZadania)}</ul>}
  </Zwin>;
  const zamontowane = zl.filter(z => z.stage === 'zamontowane' && dzien(z.stage_changed_at) === dzis && (rola !== 'monter' || !z.montaz_user || z.montaz_user === ja));
  const sZamontowane = <Zwin tytul="Zamontowane dziś" n={zamontowane.length}><ul className="dz-lista">{zamontowane.map(z => prosty(z, z.address || z.title,
    <Btn k={'cz' + z.id} cls="duzy cichy" onClick={() => zmienEtap(z, 'gotowe_do_montazu', 'cz' + z.id)}>Cofnij</Btn>))}</ul></Zwin>;

  const produkcja = zl.filter(z => ['material_zamowiony', 'produkcja'].includes(z.stage)).sort((a, b) => a.stage === b.stage ? +new Date(a.stage_changed_at) - +new Date(b.stage_changed_at) : a.stage === 'produkcja' ? -1 : 1);
  const powitanie = <div className="dz-hej"><Powitanie d={d} /></div>;

  if (rola === 'zaklad') return <div className="dz waski">{powitanie}
    <Blok tytul="Do zrobienia" n={produkcja.length}>{!produkcja.length && !zapisane.length ? <p className="card dz-pusto">Nic nie czeka na produkcję.</p> :
      <ul className="dz-karty">{zZapisanymi(produkcja, z => 'gotowe:' + z.id, 'gotowe:').map((x, i) => 'klucz' in x ? zapis(x) : <li key={x.id} className="card dz-karta">
        <div><Nazwa z={x}>{x.client_name ?? `Zlecenie nr ${x.nr}`}</Nazwa><p>Zlecenie nr {x.nr}, {x.stage === 'produkcja' ? 'produkcja zaczęta' : 'materiał zamówiony'} {dniTemu(x.stage_changed_at)}</p></div>
        <Pozycje z={x} />
        <Btn k={'egotowe:' + x.id} cls="duzy pri" onClick={() => etap(x, 'gotowe_do_montazu', 'gotowe:' + x.id, i, 'Zapisane, biuro już widzi')}><Ikona n="ok" />Gotowe do montażu</Btn>
        {x.stage === 'material_zamowiony' && <Btn k={'pr' + x.id} cls="duzy" onClick={() => zmienEtap(x, 'produkcja', 'pr' + x.id)}>Zaczynamy produkcję</Btn>}
      </li>)}</ul>}</Blok>
    {zadania(d.tasks)}
  </div>;

  if (rola === 'monter') {
    const naDzis = montazy.filter(z => dzien(z.montaz_at!) <= dzis && z.stage !== 'zamontowane' && z.stage !== 'anulowane').sort((a, b) => +new Date(a.montaz_at!) - +new Date(b.montaz_at!));
    const doUmowienia = zl.filter(z => z.stage === 'gotowe_do_montazu' && !z.montaz_at);
    return <div className="dz waski">{powitanie}
      <Blok tytul="Montaże na dziś" n={naDzis.length}>{!naDzis.length ? <p className="card dz-pusto">Na dziś nie ma montaży.</p> : <ul className="dz-karty">{naDzis.map((z, i) => { const id = 'm' + z.id; return <li key={z.id} className="card dz-karta">
        <div><p className={dzien(z.montaz_at!) < dzis ? 'dz-uwaga' : 'dz-kiedy'}>{dzien(z.montaz_at!) < dzis ? `Zaległy, termin był ${dniTemu(z.montaz_at!)}` : `Dziś o ${godz(z.montaz_at!)}`}</p><Nazwa z={z}>{z.client_name ?? `Zlecenie nr ${z.nr}`}</Nazwa><p>{z.address}</p></div>
        <div className="dz-para">{z.client_phone && <Zadzwon tel={z.client_phone} />}{z.address && <Prowadz adres={z.address} />}</div>
        <Pozycje z={z} />
        {z.stage === 'gotowe_do_montazu' ? <Btn k={'et' + z.id} cls={'duzy ' + (i === 0 ? 'pri' : 'ton')} onClick={() => zmienEtap(z, 'zamontowane')}><Ikona n="ok" />Zamontowane</Btn> : <p className="dz-uwaga">Jeszcze niegotowe: {ETAP_PL[z.stage]}</p>}
        <div className="dz-para"><button className="btn duzy" aria-expanded={otw === 'f' + id} onClick={() => przelacz('f' + id)}><Ikona n="foto" s={20} />Dodaj zdjęcie</button><button className="btn duzy" aria-expanded={otw === id} onClick={() => przelacz(id)}>Przełóż</button></div>
        {otw === 'f' + id && <Dokumentacja z={z} wpisy={null} ogr monter tylkoNowy={() => przelacz('f' + id)} />}{otw === id && formularz(z, 'montaz')}
      </li>; })}</ul>}</Blok>
      {zadania(d.tasks)}
      {doUmowienia.length > 0 && <Blok tytul="Umów z klientem" n={doUmowienia.length}><ul className="dz-karty">{doUmowienia.map(z => { const id = 'u' + z.id; return <li key={z.id} className="card dz-karta">
        <div><Nazwa z={z}>{z.client_name ?? `Zlecenie nr ${z.nr}`}</Nazwa><p>{z.address}</p></div><Pozycje z={z} />
        <div className="dz-para">{z.client_phone && <Zadzwon tel={z.client_phone} />}<button className="btn duzy ton" aria-expanded={otw === id} onClick={() => przelacz(id)}>Wpisz termin</button></div>{otw === id && formularz(z, 'montaz')}
      </li>; })}</ul></Blok>}
      <div className="dz-reszta">{sNajblizsze([])}{sZamontowane}</div>
    </div>;
  }

  const kroki = doZrobienia(d), LIMIT = 8;
  const czeka = d.proposals.filter(p => p.status === 'czeka').length;
  const lista = zZapisanymi(kroki, k => k.klucz, 'zamow-material:');
  const dzisiaj = wyjazdy(zl, dzis, dzis);
  const wyslane = d.oferty.filter(o => o.status === 'wyslana' && !kroki.some(k => k.o?.id === o.id));
  const ludzkie = zadaniaBezPowtorek(d.tasks, kroki);
  return <div className="dz">{powitanie}
    <div className="dz-kolumny">
      <Blok tytul="Do zrobienia" n={kroki.length + (czeka ? 1 : 0)}>
        {!lista.length && !czeka ? <p className="card dz-pusto"><b>Wszystko zrobione.</b> Nic na Ciebie nie czeka.</p> : <ul className="card dz-lista">
          {czeka > 0 && <li className="dz-krok"><div className="tresc"><Nazwa>Wiadomości z Telegrama</Nazwa><p>{czeka === 1 ? 'Jedna sprawa od bota czeka na Twoje „tak”.' : `Sprawy od bota, które czekają na Twoje „tak”: ${czeka}.`}</p></div><div className="akcja"><button className="btn duzy ton" onClick={() => go('propozycje')}>Sprawdź</button></div></li>}
          {(wszystkie ? lista : lista.slice(0, LIMIT)).map((x, i) => 'cofnijNa' in x ? zapis(x) : krok(x, i))}
          {lista.length > LIMIT && <li className="dz-wiecej"><button className="dz-lnk" aria-expanded={wszystkie} onClick={() => setWszystkie(!wszystkie)}>{wszystkie ? 'Pokaż mniej' : `Pokaż wszystkie (${lista.length})`}</button></li>}
        </ul>}
      </Blok>
      <div className="dz-bok">
        <Blok tytul="Wyjazdy dziś" n={dzisiaj.length}>{!dzisiaj.length ? <p className="card dz-pusto">Dziś bez wyjazdów.</p> : <ul className="card dz-lista">{dzisiaj.map(wyjazd)}</ul>}</Blok>
        {zadania(ludzkie.filter(t => !jutroDo(t)))}
        <div className="dz-reszta">
          {sNajblizsze(ludzkie.filter(jutroDo))}
          <Zwin tytul="Czekamy na odpowiedź klienta" n={wyslane.length} dopisek={wyslane.length ? `razem ${zlote(wyslane.reduce((s, o) => s + (o.wyliczenie?.brutto ?? 0), 0), false)}` : ''}><ul className="dz-lista">{wyslane.map(o => <li key={o.id} className="dz-prosty"><div>
            <button className="dz-kto" onClick={() => go('oferty', o.id)}>{o.klient?.imie_nazwisko || 'Klient bez nazwiska'}</button><p>{zlote(o.wyliczenie?.brutto, false)}, wysłana {dniTemu(o.status_at)}</p></div>
            <button className="btn duzy" onClick={() => go('oferty', o.id)}>Otwórz</button></li>)}</ul></Zwin>
          <Zwin tytul="W produkcji" n={produkcja.length}><ul className="dz-lista">{produkcja.map(z => prosty(z, `${z.stage === 'produkcja' ? 'Produkcja zaczęta' : 'Materiał zamówiony'} ${dniTemu(z.stage_changed_at)}`,
            <Btn k={'g' + z.id} cls="duzy" onClick={() => zmienEtap(z, 'gotowe_do_montazu', 'g' + z.id)}>Gotowe</Btn>))}</ul></Zwin>
          <SzybkieWyceny d={d} />
          {sZamontowane}
        </div>
      </div>
    </div>
  </div>;
}

/** Szybkie wyceny bez danych klienta: do odszukania, gdy ktoś wróci. */
function SzybkieWyceny({ d }: { d: Data }) {
  const { act, ask, go } = useP();
  const data = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { timeZone: TZ, day: '2-digit', month: '2-digit' });
  return <Zwin tytul="Szybkie wyceny" n={d.szybkie.length}><ul className="dz-lista">{d.szybkie.map(s => <li key={s.id} className="dz-prosty pion"><div>
    {s.opis.map((o, i) => <div key={i}><b>{o.tytul}</b>{o.szczegoly && <p>{o.szczegoly}</p>}</div>)}
    <p>{dzien(s.wyceniona_at) === dzienPlus(0) ? `dziś ${godz(s.wyceniona_at)}` : dniTemu(s.wyceniona_at)}, zniknie {data(s.zniknie_at)}</p></div>
    <div className="dz-cena"><b>{zlote(s.brutto, false)}</b><Btn k={'sw' + s.id} cls="duzy" onClick={async () => { const r = await act('sw' + s.id, 'oferta-z-szybkiej', { id: s.id }); if (r?.id) go('oferty', r.id); }}>Zrób ofertę</Btn></div>
    <button type="button" className="dz-lnk of-usun" onClick={() => ask({ title: `Usunąć wycenę na ${zlote(s.brutto, false)}?`, text: 'Tego nie da się cofnąć.', yes: 'Usuń', no: 'Zostaw', bad: true, onYes: () => act('swu' + s.id, 'szybka-usun', { id: s.id }, { ok: 'Wycena usunięta' }) })}>Usuń wycenę</button></li>)}</ul></Zwin>;
}
