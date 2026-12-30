'use client';
// Zlecenia: lista (najpierw to, co czeka na człowieka) i karta zlecenia (co teraz, 7 kroków, reszta zwinięta).
// Na komputerze lista po lewej i karta po prawej, na telefonie karta zajmuje cały ekran.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { OdpowiedzKlienta, Pozycje, Prowadz, TerminEdit, Zadzwon, Zwin } from './dzis.tsx';
import { Galeria } from './galeria.tsx';
import { Dokumentacja, type Wpis } from './dokumentacja.tsx';
import { Ikona } from './ikony.tsx';
import { ZadaniaKarty } from './zadania.tsx';
import { Btn, UsunNaStale, useSzeroki, useZmienEtap, ETAPY, ETAP_PL, STATUS_OFERTY, api, data as dataPl, kiedy, nrOferty, useP, zl, type Data, type Zlecenie } from './ui.tsx';
import { dniTemu, doZrobienia, dzien, imie, kwota, type Krok } from '../lib/dzis.ts';
import { FILTRY, KROKI, krokZlecenia, pasuje, stanZlecenia, termin, wFiltrze, zakonczone, type Filtr, type Stan } from '../lib/zlecenia.ts';

const nazwisko = (z: Zlecenie) => z.client_name || `Zlecenie nr ${z.nr}`;
const duza = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t;

function Wiersz({ s, wybrany, flash }: { s: Stan; wybrany: boolean; flash: boolean }) {
  const { go } = useP();
  const { z } = s, n = krokZlecenia(z);
  return <li><button type="button" id={'z-' + z.id} className={'zl-wiersz' + (flash ? ' flash' : '')} aria-current={wybrany || undefined} onClick={() => go('zlecenia', z.id)}>
    <b>{nazwisko(z)}</b><Ikona n="dalej" s={20} />
    {z.title && <span className="opis">{z.title}</span>}
    <span className={'stan' + (s.czeka ? ' czeka' : '')}>{s.tekst}</span>
    {z.stage !== 'anulowane' && <span className="zl-pasek" aria-hidden>{KROKI.map((k, i) => <i key={k} className={i < n ? 'jest' : ''} />)}</span>}
  </button></li>;
}

export function Zlecenia({ d, flash }: { d: Data; flash: Set<string> }) {
  const { sel } = useP();
  const szeroki = useSzeroki();
  const rola = d.user.role, ogr = rola === 'zaklad' || rola === 'monter';
  const [filtr, setFiltr] = useState<Filtr>('wszystkie');
  const [q, setQ] = useState('');
  const kroki = ogr ? [] : doZrobienia(d);
  const kolej = (s: Stan) => s.kroki[0] ? kroki.indexOf(s.kroki[0]) : s.z.montaz_at ? +new Date(s.z.montaz_at) : +new Date(s.z.stage_changed_at);
  const najblizej = (z: Zlecenie) => Math.min(...[z.pomiar_at, z.montaz_at].filter(t => t && +new Date(t) > Date.now()).map(t => +new Date(t!)), Infinity);
  const wszystkie = d.zlecenia.map(z => stanZlecenia(z, d, kroki));
  const szuka = q.trim().length > 0;
  const widoczne = wszystkie.filter(s => szuka ? pasuje(s.z, q) : wFiltrze(s.z, filtr));
  const czeka = widoczne.filter(s => s.czeka).sort((a, b) => kolej(a) - kolej(b));
  // reszta: najpierw najbliższy termin, potem to, co najdłużej stoi
  const idzie = widoczne.filter(s => !s.czeka && !zakonczone(s.z)).sort((a, b) => { const x = najblizej(a.z), y = najblizej(b.z); return x === y ? +new Date(a.z.stage_changed_at) - +new Date(b.z.stage_changed_at) : x - y; });
  const koniec = (szuka ? widoczne : filtr === 'wszystkie' ? wszystkie : []).filter(s => zakonczone(s.z)).sort((a, b) => +new Date(b.z.stage_changed_at) - +new Date(a.z.stage_changed_at));

  const nowe = sel === 'nowe' && !ogr;
  // na komputerze obok listy zawsze jest karta: wybrana albo pierwsza z góry
  const wybrane = wszystkie.find(s => s.z.id === sel) ?? (szeroki && !sel ? czeka[0] ?? idzie[0] : undefined);
  const otwarte = nowe || !!sel;

  // telefon: po powrocie z karty lista jest w tym samym miejscu, w którym ją zostawiliśmy
  const miejsce = useRef(0);
  useEffect(() => { if (otwarte) return; const f = () => { miejsce.current = scrollY; }; addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, [otwarte]);
  useLayoutEffect(() => { if (!otwarte && !szeroki && miejsce.current) { const y = miejsce.current; scrollTo(0, y); const t = setTimeout(() => scrollTo(0, y), 30); return () => clearTimeout(t); } }, [otwarte, szeroki]);
  useEffect(() => { if (sel && szeroki) document.getElementById('z-' + sel)?.scrollIntoView({ block: 'nearest' }); }, [sel, szeroki]);

  const grupa = (tytul: string, l: Stan[]) => l.length > 0 && <section className="dz-blok"><h2>{tytul}<span>{l.length}</span></h2>
    <ul className="card dz-lista zl-lista">{l.map(s => <Wiersz key={s.z.id} s={s} wybrany={s.z.id === wybrane?.z.id} flash={flash.has(s.z.id)} />)}</ul></section>;
  return <main className={'zl-uklad' + (otwarte ? ' karta-otwarta' : '')}>
    <div className="zl-lewa">
      <label className="zl-szukaj"><Ikona n="szukaj" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Nazwisko, telefon, adres" aria-label="Szukaj zlecenia" /></label>
      {!ogr && !szuka && <div className="zl-filtry" role="group" aria-label="Pokaż">{FILTRY.map(([k, l]) => <button key={k} type="button" aria-pressed={filtr === k} onClick={() => setFiltr(k)}>{l} <span>{d.zlecenia.filter(z => wFiltrze(z, k)).length}</span></button>)}</div>}
      {grupa('Czeka na Ciebie', czeka)}
      {grupa(ogr ? 'Pozostałe' : 'Idzie zgodnie z planem', idzie)}
      {!czeka.length && !idzie.length && !(szuka && koniec.length) && <p className="card dz-pusto">{szuka ? <><b>Nikogo takiego nie ma.</b> Sprawdź pisownię albo wpisz kawałek numeru telefonu.</>
        : filtr !== 'wszystkie' ? 'Nic tu teraz nie ma.' : ogr ? 'Nic tu teraz nie ma.' : <><b>Nie ma otwartych zleceń.</b> Kliknij „Dodaj”, gdy ktoś zadzwoni.</>}</p>}
      {szuka ? grupa('Zakończone', koniec) : <Zwin tytul="Zakończone" dopisek="z ostatnich 60 dni" n={koniec.length}><ul className="dz-lista zl-lista">{koniec.map(s => <Wiersz key={s.z.id} s={s} wybrany={s.z.id === wybrane?.z.id} flash={flash.has(s.z.id)} />)}</ul></Zwin>}
    </div>
    <div className="zl-prawa">
      {nowe ? <NoweZapytanie d={d} /> : wybrane ? <KartaZlecenia key={wybrane.z.id} s={wybrane} d={d} />
        : sel ? <p className="card dz-pusto"><b>Nie ma tego zlecenia.</b> Mogło zostać zakończone dawno temu.</p> : null}
    </div>
  </main>;
}

/** „Ktoś zadzwonił”: nowy klient i, jeśli już wiadomo, termin pomiaru. Adres #zlecenia/nowe, więc otwiera go też „Dodaj”. */
function NoweZapytanie({ d }: { d: Data }) {
  const { act, go } = useP();
  const [f, setF] = useState({ name: '', phone: '', title: '', address: '', pomiar: '', kto: d.ludzie.find(l => l.role === 'wlasciciel')?.id ?? '' });
  const jada = d.ludzie.filter(l => ['wlasciciel', 'biuro'].includes(l.role));
  const [brak, setBrak] = useState<null | 'name' | 'title'>(null);
  const form = useRef<HTMLFormElement>(null);
  const pole = (k: 'name' | 'phone' | 'title' | 'address', l: string, p: string, r: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <label className="fld">{l}<input className="in" placeholder={p} name={k} value={f[k]} aria-invalid={brak === k || undefined} onChange={e => { setBrak(null); setF({ ...f, [k]: e.target.value }); }} {...r} />
      {brak === k && <span className="bad" role="alert">{k === 'name' ? 'Wpisz nazwisko albo telefon.' : 'Wpisz choć jedno słowo, na przykład „rolety”.'}</span>}</label>;
  const zapisz = async () => {
    const b = !f.name.trim() && !f.phone.trim() ? 'name' as const : !f.title.trim() ? 'title' as const : null;
    if (b) { setBrak(b); form.current?.querySelector<HTMLInputElement>(`[name=${b}]`)?.focus(); return; }
    const r = await act('zl-nowe', 'zlecenie-nowe', { title: f.title, address: f.address, klient: { imie_nazwisko: f.name, telefon: f.phone, adres: f.address }, pomiar_at: f.pomiar ? new Date(f.pomiar).toISOString() : null, pomiar_user: f.kto || null }, { ok: f.pomiar ? 'Zapytanie dodane, pomiar umówiony' : 'Zapytanie dodane' });
    if (r) go('zlecenia');
  };
  return <div className="card zl-karta"><Wstecz /><h2>Ktoś zadzwonił</h2>
    <form ref={form} className="zl-form" onSubmit={e => { e.preventDefault(); zapisz(); }}>
      {pole('name', 'Imię i nazwisko', 'np. Anna Nowak')}
      {pole('phone', 'Telefon', 'np. 601 234 567', { inputMode: 'tel' })}
      {pole('title', 'Czego potrzebuje', 'np. rolety dzień-noc, 5 okien')}
      {pole('address', 'Adres pomiaru', 'np. Słoneczna 12, Kraków')}
      <label className="fld">Termin pomiaru, jeśli już ustalony<input className="in" type="datetime-local" value={f.pomiar} onChange={e => setF({ ...f, pomiar: e.target.value })} /></label>
      {f.pomiar && jada.length > 1 && <label className="fld">Kto jedzie<select className="in" value={f.kto} onChange={e => setF({ ...f, kto: e.target.value })}>{jada.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
      {!f.pomiar && <p className="meta">Bez terminu przypomnimy w „Dziś”, że trzeba umówić pomiar.</p>}
      <div className="dz-para"><Btn k="zl-nowe" cls="duzy pri" onClick={zapisz}>Zapisz</Btn><button type="button" className="btn duzy" onClick={() => go('zlecenia')}>Anuluj</button></div>
    </form></div>;
}
/** Tablet: powrót do listy (na telefonie jest w nagłówku, na komputerze lista stoi obok). */
const Wstecz = () => { const { go } = useP(); return <button type="button" className="dz-lnk zl-wstecz" onClick={() => go('zlecenia')}><Ikona n="wroc" s={20} />Zlecenia</button>; };

/** Zielone pole „Teraz”: jedno zdanie, co dalej, i jeden przycisk, który to robi. */
function Teraz({ s, d }: { s: Stan; d: Data }) {
  const { act, go, ask } = useP();
  const zmienEtap = useZmienEtap();
  const [otw, setOtw] = useState<null | 'pomiar' | 'montaz' | 'odp'>(null);
  const { z } = s, rola = d.user.role, ogr = rola === 'zaklad' || rola === 'monter';
  const przelacz = (k: 'pomiar' | 'montaz' | 'odp') => setOtw(otw === k ? null : k);
  const zrobOferte = async () => { const r = await act('of' + z.id, 'oferta-nowa', { client_id: z.client_id, order_id: z.id }); if (r?.id) go('oferty', r.id); };
  const etap = (stage: string, tekst: string, cls = 'pri') => <Btn k={'et' + z.id} cls={'duzy ' + cls} onClick={() => zmienEtap(z, stage)}><Ikona n="ok" s={20} />{tekst}</Btn>;
  const rozwin = (k: 'pomiar' | 'montaz' | 'odp', tekst: string, cls = 'pri') => <button type="button" className={'btn duzy ' + cls} aria-expanded={otw === k} onClick={() => przelacz(k)}>{tekst}</button>;
  const link = (k: 'pomiar' | 'montaz' | 'odp', tekst: string) => <button type="button" className="dz-lnk" aria-expanded={otw === k} onClick={() => przelacz(k)}>{tekst}</button>;
  const pole = (klucz: string, tytul: string, opis: React.ReactNode, akcja: React.ReactNode, wazne: boolean, k?: Krok) => <section key={klucz} className={'zl-teraz' + (wazne ? '' : ' spokojne')}>
    <div className="naglowek">{k && k !== s.kroki[0] ? 'Oprócz tego' : 'Teraz'}</div><h3>{tytul}</h3>{opis && <p>{opis}</p>}{akcja && <div className="akcje">{akcja}</div>}
    {(otw === 'pomiar' || otw === 'montaz') && <div className="dz-form">{z.client_phone && <p className="meta">Zadzwoń i ustal termin: <a href={`tel:${z.client_phone}`}><b>{z.client_phone}</b></a></p>}<TerminEdit z={z} rodzaj={otw} d={d} onDone={() => setOtw(null)} /></div>}
    {otw === 'odp' && wyslana && (!k || k.rodzaj === 'odpowiedz') && <OdpowiedzKlienta o={wyslana} kto={nazwisko(z)} zadanie={k?.zadanie} onDone={() => setOtw(null)} />}
  </section>;
  const wyslana = d.oferty.find(o => o.order_id === z.id && o.status === 'wyslana');

  const krok = (k: Krok) => {
    const ile = kwota(k.o?.wyliczenie?.brutto), doOferty = (t: string) => <button type="button" className="btn duzy pri" onClick={() => go('oferty', k.o!.id)}>{t}</button>;
    switch (k.rodzaj) {
      case 'wyslij': return pole(k.klucz, k.o!.status === 'szkic' ? `Sprawdź ofertę na ${ile} i wyślij klientowi` : `Wyślij klientowi ofertę${ile ? ' na ' + ile : ''}`, null, doOferty('Otwórz ofertę'), true, k);
      case 'dokoncz': return pole(k.klucz, 'Dokończ ofertę', k.tekst, doOferty('Otwórz ofertę'), true, k);
      case 'material': return pole(k.klucz, 'Zamów materiał', dniTemu(z.stage_changed_at) === 'dziś' ? 'Klient przyjął ofertę dziś.' : `Klient przyjął ofertę ${dniTemu(z.stage_changed_at)}.`, etap('material_zamowiony', 'Materiał zamówiony'), true, k);
      case 'odpowiedz': return pole(k.klucz, 'Zadzwoń i zapytaj o ofertę', k.tekst, <>{rozwin('odp', 'Klient odpowiedział')}</>, true, k);
      case 'po-pomiarze': return pole(k.klucz, 'Zrób ofertę', k.tekst, <><Btn k={'of' + z.id} cls="duzy pri" onClick={zrobOferte}>Zrób ofertę</Btn>{z.stage !== 'wycena' && link('pomiar', 'Pomiaru nie było, zmień termin')}</>, true, k);
      case 'umow-pomiar': return pole(k.klucz, 'Umów pomiar', 'Nie ma jeszcze terminu.', rozwin('pomiar', 'Wpisz termin'), true, k);
      case 'umow-montaz': return pole(k.klucz, 'Umów montaż', 'Wszystko gotowe, nie ma terminu.', rozwin('montaz', 'Wpisz termin'), true, k);
      case 'montaz-zalegly': return pole(k.klucz, z.stage === 'gotowe_do_montazu' ? 'Czy wszystko zamontowane?' : 'Zmień termin montażu', k.tekst.replace(/ Czy wszystko zamontowane\?$/, ''),
        z.stage === 'gotowe_do_montazu' ? <>{etap('zamontowane', 'Zamontowane')}{link('montaz', 'Nie, zmień termin')}</> : rozwin('montaz', 'Zmień termin'), true, k);
      case 'rezygnacja': return pole(k.klucz, 'Klient nie wziął oferty', 'Możesz zamknąć zlecenie albo przygotować nową ofertę.', <>
        <Btn k={'et' + z.id} cls="duzy pri" onClick={() => ask({ title: `Zamknąć zlecenie: ${nazwisko(z)}?`, text: 'Trafi do zakończonych. Można je potem przywrócić.', yes: 'Tak, zamknij', no: 'Wróć', onYes: () => zmienEtap(z, 'anulowane') })}>Zamknij zlecenie</Btn>
        <Btn k={'of' + z.id} cls="duzy" onClick={zrobOferte}>Nowa oferta</Btn></>, true, k);
    }
  };
  if (s.kroki.length) return <>{s.kroki.map(krok)}</>;

  const jedzie = (id: string | null) => { const l = d.ludzie.find(l => l.id === id); return l ? (l.id === d.user.id ? 'Jedziesz Ty.' : `Jedzie ${imie(l.name)}.`) : ''; };
  const spokojne = (tytul: string, opis: React.ReactNode = null, akcja: React.ReactNode = null, wazne = false) => pole('t', tytul, opis, akcja, wazne);
  const montuje = !ogr || rola === 'monter';
  switch (z.stage) {
    case 'zapytanie': case 'pomiar':
      if (ogr) return spokojne(s.tekst);
      return z.pomiar_at && +new Date(z.pomiar_at) > Date.now() ? spokojne(`Pomiar ${termin(z.pomiar_at)}`, jedzie(z.pomiar_user), link('pomiar', 'Zmień termin')) : spokojne(s.tekst, 'Następny krok to oferta.', <Btn k={'of' + z.id} cls="duzy" onClick={zrobOferte}>Zrób ofertę</Btn>);
    case 'wycena': return wyslana && !ogr ? spokojne('Czekamy na odpowiedź klienta', `Oferta ${kwota(wyslana.wyliczenie?.brutto)} wysłana ${dniTemu(wyslana.status_at)}.`, rozwin('odp', 'Klient odpowiedział', 'ton')) : spokojne(s.tekst);
    case 'zaakceptowana': return spokojne('Czekamy na materiał');
    case 'material_zamowiony': return rola === 'monter' ? spokojne('Jeszcze niegotowe', 'Materiał jest zamówiony.')
      : spokojne(rola === 'zaklad' ? 'Można zaczynać produkcję' : 'Materiał zamówiony', `Zamówiony ${dniTemu(z.stage_changed_at)}.`, <>{etap('produkcja', 'Zaczynamy produkcję', rola === 'zaklad' ? 'pri' : 'ton')}{etap('gotowe_do_montazu', 'Już gotowe', '')}</>, rola === 'zaklad');
    case 'produkcja': return rola === 'monter' ? spokojne('Jeszcze niegotowe', s.tekst + '.') : spokojne('W produkcji', `Produkcja zaczęta ${dniTemu(z.stage_changed_at)}.`, etap('gotowe_do_montazu', 'Gotowe do montażu', rola === 'zaklad' ? 'pri' : 'ton'), rola === 'zaklad');
    case 'gotowe_do_montazu': {
      if (!z.montaz_at) return spokojne(montuje ? 'Umów montaż' : 'Gotowe do montażu', montuje ? 'Wszystko gotowe, nie ma terminu.' : 'Czeka na termin montażu.', montuje && rozwin('montaz', 'Wpisz termin'), montuje);
      const juz = dzien(z.montaz_at) <= dzien(new Date());
      return spokojne(`Montaż ${termin(z.montaz_at)}`, jedzie(z.montaz_user), montuje && <>{juz && etap('zamontowane', 'Zamontowane', rola === 'monter' ? 'pri' : 'ton')}{link('montaz', 'Zmień termin')}</>, juz && rola === 'monter');
    }
    case 'zamontowane': return spokojne('Wszystko zrobione', `${s.tekst}.`, montuje && <Btn k={'et' + z.id} cls="duzy" onClick={() => zmienEtap(z, 'gotowe_do_montazu')}>Cofnij, to pomyłka</Btn>);
    default: return spokojne('Zlecenie zamknięte', `${s.tekst}.`);
  }
}

function KartaZlecenia({ s, d }: { s: Stan; d: Data }) {
  const { act, go } = useP();
  const zmienEtap = useZmienEtap();
  const { z } = s, rola = d.user.role, ogr = rola === 'zaklad' || rola === 'monter';
  const [karta, setKarta] = useState<{ historia: { at: string; actor: string; action: string; details: any }[]; zdjecia: string[]; zdjecia_ukryte?: boolean; dokumentacja: Wpis[] } | null>(null);
  const [edit, setEdit] = useState<null | { title: string; address: string; note: string }>(null);
  const [reczny, setReczny] = useState(false);
  const [termEd, setTermEd] = useState<null | 'pomiar' | 'montaz'>(null);
  const [ileZadan, setIleZadan] = useState<number>();
  useEffect(() => { api('zlecenie-karta', { id: z.id }).then(setKarta).catch(() => setKarta({ historia: [], zdjecia: [], dokumentacja: [] })); }, [z.id, z.stage, z.pomiar_at, z.montaz_at, z.updated_at]);

  const n = krokZlecenia(z);
  const dozwolone = rola === 'zaklad' ? [z.stage, 'produkcja', 'gotowe_do_montazu'] : rola === 'monter' ? [z.stage, 'zamontowane', ...(z.stage === 'zamontowane' ? ['gotowe_do_montazu'] : [])] : ETAPY.map(([k]) => k);
  // pozycje z obowiązującej oferty, a gdy jest tylko szkic, to z niego (zakład i monter dostają je bez cen z serwera)
  const szkic = d.oferty.find(o => o.order_id === z.id && o.status === 'szkic');
  const pozycje = z.pozycje.length ? z.pozycje : (szkic?.wyliczenie?.pozycje ?? []).map(p => ({ nazwa: p.nazwa, opis: p.opis, ilosc: p.ilosc, dodatki: p.dodatki.map(x => x.name) }));
  const wazna = z.historia_ofert.find(o => o.status === 'przyjeta') ?? z.historia_ofert.find(o => ['wyslana', 'gotowa'].includes(o.status)) ?? z.historia_ofert.find(o => o.status === 'szkic');
  const osoba = (id: string | null) => imie(d.ludzie.find(l => l.id === id)?.name);
  const wierszTerminu = (r: 'pomiar' | 'montaz') => {
    const at = r === 'pomiar' ? z.pomiar_at : z.montaz_at, kto = osoba(r === 'pomiar' ? z.pomiar_user : z.montaz_user);
    if (!at) return null;
    const wolno = !zakonczone(z) && (!ogr || (rola === 'monter' && r === 'montaz'));
    return <div className="zl-termin"><span>{r === 'pomiar' ? 'Pomiar' : 'Montaż'}: <b>{termin(at)}</b>{kto && `, ${kto}`}</span>
      {wolno && <button type="button" className="dz-lnk" aria-expanded={termEd === r} onClick={() => setTermEd(termEd === r ? null : r)}>Zmień</button>}
      {termEd === r && <div className="dz-form"><TerminEdit z={z} rodzaj={r} d={d} onDone={() => setTermEd(null)} /></div>}</div>;
  };

  return <div className="card zl-karta">
    <Wstecz />
    <header><h2>{nazwisko(z)}</h2>
      {z.title && <p>{z.title}</p>}
      {(z.address || z.client_phone) && <p className="male">{[z.address, z.client_phone].filter(Boolean).join(' · ')}</p>}
      {z.note && !edit && <p className="zl-notatka pre">{z.note}</p>}
    </header>
    {(z.client_phone || z.address) && <div className="dz-para">{z.client_phone && <Zadzwon tel={z.client_phone} />}{z.address && <Prowadz adres={z.address} />}</div>}

    <Teraz s={s} d={d} />

    <section className="zl-kroki card">
      {z.stage !== 'anulowane' && <ol>{KROKI.map((k, i) => <li key={k} className={i < n ? 'jest' : i === n ? 'teraz' : ''} aria-current={i === n ? 'step' : undefined}><i>{i < n ? <Ikona n="ok" s={16} /> : i + 1}</i><span>{k}</span></li>)}</ol>}
      {wierszTerminu('pomiar')}{wierszTerminu('montaz')}
      {dozwolone.length > 1 && <button type="button" className="dz-lnk" aria-expanded={reczny} onClick={() => setReczny(!reczny)}>{reczny ? 'Ukryj zmianę etapu' : 'Zmień etap ręcznie'}</button>}
      {reczny && <label className="fld">Etap zlecenia<select className="in" value={z.stage} onChange={e => zmienEtap(z, e.target.value)}>
        {ETAPY.filter(([k]) => dozwolone.includes(k)).map(([k, l]) => <option key={k} value={k}>{duza(l)}</option>)}</select></label>}
    </section>

    {pozycje.length > 0 && <section className="dz-blok"><h2>Co robimy</h2><div className="zl-co"><Pozycje z={{ pozycje }} /></div></section>}

    <div className="dz-reszta">
      {!ogr && <Zwin tytul="Oferta" zawsze n={z.historia_ofert.length > 1 ? z.historia_ofert.length : undefined} dopisek={wazna ? `${wazna.brutto ? zl(wazna.brutto, false) + ', ' : ''}${STATUS_OFERTY[wazna.status]}` : 'jeszcze nie ma'}><OfertyZlecenia z={z} /></Zwin>}
      {(rola !== 'zaklad' || z.zdjecia + z.opisy > 0) && <Zwin tytul="Zdjęcia i notatki" zawsze n={z.zdjecia + z.opisy}><div className="zl-w">
        {karta?.zdjecia.length ? <div className="sec"><h3>Zdjęcia z pomiaru</h3>
          <Galeria urls={karta.zdjecia} />
          {!ogr && <p className="meta mt6">{karta.zdjecia_ukryte ? 'Zakład i monter nie widzą zdjęć z cenami.' : 'Zakład i monter widzą te zdjęcia.'} <button className="lnk sm" onClick={() => act('pc' + z.id, 'pomiar-ceny', { order_id: z.id, z_cenami: !karta.zdjecia_ukryte }, { ok: 'Zapisane' })}>{karta.zdjecia_ukryte ? 'Pokaż im' : 'Ukryj'}</button></p>}</div> : null}
        <Dokumentacja z={z} wpisy={karta?.dokumentacja ?? null} ogr={ogr} monter={rola === 'monter'} />
      </div></Zwin>}
      {!ogr && <Zwin tytul="Zadania" zawsze n={ileZadan}><div className="zl-w bez-tytulu"><ZadaniaKarty d={d} orderId={z.id} odswiez={z.updated_at} onIle={setIleZadan} /></div></Zwin>}
      {!ogr && <Zwin tytul="Dane zlecenia" zawsze dopisek={`nr ${z.nr}, od ${dataPl(z.created_at)}`}><div className="zl-w">{edit ? <form className="zl-form" onSubmit={e => e.preventDefault()}>
        <label className="fld">Czego dotyczy<input className="in" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} /></label>
        <label className="fld">Adres<input className="in" value={edit.address} onChange={e => setEdit({ ...edit, address: e.target.value })} /></label>
        <label className="fld">Notatka<textarea className="in" rows={3} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} placeholder="np. 3 piętro bez windy" /></label>
        <div className="dz-para"><Btn k="zl-zap" cls="duzy pri" onClick={async () => { if (await act('zl-zap', 'zlecenie-zapisz', { id: z.id, ...edit }, { ok: 'Zapisane' })) setEdit(null); }}>Zapisz</Btn>
          <button type="button" className="btn duzy" onClick={() => setEdit(null)}>Anuluj</button></div></form>
        : <><button type="button" className="btn duzy" onClick={() => setEdit({ title: z.title, address: z.address, note: z.note })}>Zmień opis, adres lub notatkę</button>
          {z.client_id && <button type="button" className="btn duzy" onClick={() => go('klienci', z.client_id!)}>Karta klienta</button>}</>}</div></Zwin>}
      <Zwin tytul="Historia" zawsze><div className="zl-w">{!karta ? <span className="sk" style={{ height: 60 }} /> : !karta.historia.length ? <p className="meta">Brak wpisów.</p> :
        <ul className="hist">{karta.historia.map((h, i) => <li key={i}><span className="meta">{kiedy(h.at)}</span> {(AKCJA_HIST[h.action] ?? (() => h.action))(h.details)}<small> · {h.actor.replace(/^telegram:/, 'Telegram: ')}</small></li>)}</ul>}</div></Zwin>
    </div>
    {d.owner && <UsunNaStale rodzaj="zlecenie" id={z.id} tytul={`Usunąć zlecenie nr ${z.nr}${z.client_name ? ', ' + z.client_name : ''}?`} napis="Usuń zlecenie" ok="Zlecenie usunięte" poUsunieciu={() => go('zlecenia')} />}
  </div>;
}

/** Wszystkie oferty zlecenia po kolei (z korektami, odrzuconymi i zastąpionymi), wyróżniona ta, która obowiązuje. */
function OfertyZlecenia({ z }: { z: Data['zlecenia'][number] }) {
  const { act, go } = useP();
  const h = z.historia_ofert ?? [];
  const obow = h.find(o => o.status === 'przyjeta') ?? h.find(o => ['wyslana', 'gotowa'].includes(o.status));
  const zastapione = new Set(h.map(o => o.zastepuje).filter(Boolean));
  const nowa = async () => { const r = await act('of' + z.id, 'oferta-nowa', { order_id: z.id, client_id: z.client_id }, { ok: 'Nowy szkic oferty' }); if (r?.id) go('oferty', r.id); };
  const korekta = async (id: string) => { const r = await act('kor' + id, 'oferta-korekta', { id }, { ok: 'Szkic korekty' }); if (r?.id) go('oferty', r.id); };
  const status = (o: typeof h[number]) => o.status === 'anulowana' && o.nr && zastapione.has(o.nr) ? 'Zastąpiona korektą'
    : o === obow ? (o.status === 'przyjeta' ? 'Przyjęta · obowiązuje' : `${STATUS_OFERTY[o.status]} · aktualna`) : STATUS_OFERTY[o.status];
  return <div className="zl-w">
    {!h.length ? <p className="meta">Jeszcze nie ma oferty. Zrób ją tutaj albo podyktuj wymiary botowi na Telegramie.</p> :
      <ul className="of-hist">{h.map(o => <li key={o.id} className={(o === obow ? 'obow' : '') + (['anulowana', 'odrzucona'].includes(o.status) ? ' stara' : '')}>
        <button className="of-h-main" onClick={() => go('oferty', o.id)}>
          <b>{o.nr ? `Oferta ${nrOferty(o)}` : 'Szkic oferty'}</b>{o.zastepuje ? <span className="meta"> · korekta oferty {o.zastepuje}</span> : null}
          <small>{dataPl(o.created_at)}{o.autor ? ` · ${o.autor.replace(/^telegram:/, '')}` : ''}{o.z_telegrama ? ' · z Telegrama' : ''}</small>
        </button>
        <span className="of-h-kw num">{o.brutto ? zl(o.brutto, false) : '—'}</span>
        <span className={'pill os-' + o.status}>{status(o)}</span>
        {['gotowa', 'wyslana', 'przyjeta'].includes(o.status) && <Btn k={'kor' + o.id} cls="xs" onClick={() => korekta(o.id)}>Korekta</Btn>}
      </li>)}</ul>}
    <Btn k={'of' + z.id} cls="duzy" onClick={nowa}><Ikona n="plus" s={20} />Nowa oferta</Btn>
  </div>;
}

const AKCJA_HIST: Record<string, (x: any) => string> = {
  'Oferta dopięta do zlecenia': () => 'Szkic oferty dopięty do zlecenia',
  'Korekta oferty (szkic)': x => `Korekta oferty${x?.nr ? ' nr ' + x.nr : ''} (szkic)`,
  'Nowa oferta (szkic)': () => 'Nowy szkic oferty',
  'Zmieniono etap zlecenia': x => `Etap: ${ETAP_PL[x?.stage] ?? x?.stage}`,
  'Termin pomiaru': x => x?.at ? `Pomiar umówiony: ${kiedy(x.at)}` : 'Termin pomiaru usunięty',
  'Termin montażu': x => x?.at ? `Montaż umówiony: ${kiedy(x.at)}` : 'Termin montażu usunięty',
  'Nowe zlecenie': () => 'Zlecenie utworzone',
  'Zatwierdzono ofertę': x => `Oferta nr ${x?.nr} zatwierdzona${x?.brutto ? ` (${zl(x.brutto, false)})` : ''}`,
  'Dodano do dokumentacji': x => `Dodano do dokumentacji${x?.pliki ? ` (pliki: ${x.pliki})` : ''}`,
  'Usunięto ofertę': x => `Usunięto ofertę${x?.nr ? ' nr ' + x.nr : ' (szkic)'}`,
  'Status oferty': x => `Oferta${x?.nr ? ' nr ' + x.nr : ''}: ${STATUS_OFERTY[x?.status] ?? x?.status}`,
};
