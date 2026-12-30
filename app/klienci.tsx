'use client';
// Klienci: lista z szukaniem i karta klienta (dane, zlecenia, oferty). Układ jak w Zleceniach: obok siebie na komputerze, osobno na telefonie.
import { useEffect, useRef, useState } from 'react';
import { Prowadz, Zadzwon, Zwin } from './dzis.tsx';
import { Ikona } from './ikony.tsx';
import { OsobaFirma } from './oferta.tsx';
import { Btn, ETAP_PL, STATUS_OFERTY, UsunNaStale, api, data as dataPl, useP, useSzeroki, zl, type Data, type KlientRow } from './ui.tsx';
import { doZrobienia } from '../lib/dzis.ts';
import { stanZlecenia, tekstPasuje, zakonczone } from '../lib/zlecenia.ts';

type Dane = { id?: string; name: string; phone: string; email: string; address: string; note: string; firma: boolean };
interface Karta extends Required<Dane> { created_at: string; zlecenia: { id: string; nr: number; title: string; stage: string; created_at: string }[]; oferty: { id: string; nr: number | null; status: string; created_at: string; brutto: number | null }[] }
const PUSTY: Dane = { name: '', phone: '', email: '', address: '', note: '', firma: false };
const duza = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t;
const opisKlienta = (k: KlientRow) => k.zlecenia >= 2 ? `Stały klient, zlecenia: ${k.zlecenia}` : k.zlecenia === 1 ? '1 zlecenie' : 'Bez zleceń';

export function Klienci({ d }: { d: Data }) {
  const { go, sel } = useP();
  const szeroki = useSzeroki();
  const [q, setQ] = useState('');
  const kroki = doZrobienia(d);
  /** Co się u klienta dzieje teraz: stan jego otwartego zlecenia. */
  const teraz = (k: KlientRow) => { const l = d.zlecenia.filter(z => z.client_id === k.id && !zakonczone(z)).map(z => stanZlecenia(z, d, kroki)); return l.find(s => s.czeka) ?? l[0]; };
  const lista = d.klienci.filter(k => tekstPasuje(q, k.phone, `${k.name} ${k.address} ${k.email}`)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const nowy = sel === 'nowy';
  const id = nowy ? null : sel ?? (szeroki ? lista[0]?.id : null);
  return <main className={'zl-uklad' + (sel ? ' karta-otwarta' : '')}>
    <div className="zl-lewa">
      <label className="zl-szukaj"><Ikona n="szukaj" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Nazwisko, telefon, adres" aria-label="Szukaj klienta" /></label>
      <button type="button" className="btn duzy ton" onClick={() => go('klienci', 'nowy')}><Ikona n="plus" s={20} />Nowy klient</button>
      {!lista.length ? <p className="card dz-pusto">{q.trim() ? <><b>Nikogo takiego nie ma.</b> Sprawdź pisownię albo wpisz kawałek numeru telefonu.</> : <><b>Nie ma jeszcze klientów.</b> Pojawią się tu sami, gdy dodasz zlecenie lub ofertę.</>}</p> :
        <ul className="card dz-lista zl-lista">{lista.map(k => { const s = teraz(k); return <li key={k.id}><button type="button" className="zl-wiersz" aria-current={k.id === id || undefined} onClick={() => go('klienci', k.id)}>
          <b>{k.name}</b><Ikona n="dalej" s={20} />
          {(k.address || k.phone) && <span className="opis">{k.address || k.phone}</span>}
          {s ? <span className={'stan' + (s.czeka ? ' czeka' : '')}>{s.tekst}</span> : <span className="opis">{opisKlienta(k)}</span>}
        </button></li>; })}</ul>}
    </div>
    <div className="zl-prawa">{nowy ? <div className="card zl-karta"><Wstecz /><h2>Nowy klient</h2><FormKlienta v={PUSTY} onDone={nowyId => go('klienci', nowyId)} /></div> : id ? <KartaKlienta key={id} id={id} d={d} /> : null}</div>
  </main>;
}
const Wstecz = () => { const { go } = useP(); return <button type="button" className="dz-lnk zl-wstecz" onClick={() => go('klienci')}><Ikona n="wroc" s={20} />Klienci</button>; };

function KartaKlienta({ id, d }: { id: string; d: Data }) {
  const { act, go } = useP();
  const [k, setK] = useState<Karta | null | 'brak'>(null);
  const [edycja, setEdycja] = useState(false);
  const wiersz = d.klienci.find(x => x.id === id);
  const wczytaj = () => api('klient-karta', { id }).then(setK).catch(() => setK('brak'));
  const slad = d.zlecenia.filter(z => z.client_id === id).map(z => z.updated_at).join();
  useEffect(() => { wczytaj(); }, [id, slad, wiersz?.zlecenia]); // eslint-disable-line react-hooks/exhaustive-deps
  if (k === 'brak') return <p className="card dz-pusto"><b>Nie ma tego klienta.</b></p>;
  if (!k) return <div className="card zl-karta"><Wstecz /><header><h2>{wiersz?.name}</h2></header><span className="sk" style={{ height: 160 }} /></div>;
  const kroki = doZrobienia(d);
  // starsze zakończone zlecenia nie są już wczytywane do panelu: zostaje sam wpis
  const zlecenie = (z: Karta['zlecenia'][number]) => {
    const pelne = d.zlecenia.find(x => x.id === z.id), s = pelne && stanZlecenia(pelne, d, kroki);
    const tresc = <><b>{z.title || `Zlecenie nr ${z.nr}`}</b>{pelne && <Ikona n="dalej" s={20} />}<span className={'stan' + (s?.czeka ? ' czeka' : s ? '' : ' dawne')}>{s?.tekst ?? duza(ETAP_PL[z.stage])}</span><span className="opis">nr {z.nr}, {dataPl(z.created_at)}</span></>;
    return <li key={z.id}>{pelne ? <button type="button" className="zl-wiersz" onClick={() => go('zlecenia', z.id)}>{tresc}</button> : <div className="zl-wiersz">{tresc}</div>}</li>;
  };
  return <div className="card zl-karta"><Wstecz />
    {edycja ? <><h2>Dane klienta</h2><FormKlienta v={k} onDone={zapisane => { if (zapisane) wczytaj(); setEdycja(false); }} /></> : <>
      <header><h2>{k.name}</h2>
        <p>{[k.firma && 'Firma', wiersz && opisKlienta(wiersz)].filter(Boolean).join(', ')}{wiersz && wiersz.obrot > 0 ? `, razem ${zl(wiersz.obrot, false)}` : ''}</p>
        {[k.address, k.phone, k.email].some(Boolean) && <p className="male">{[k.address, k.phone, k.email].filter(Boolean).join(' · ')}</p>}
        {k.note && <p className="zl-notatka pre">{k.note}</p>}</header>
      {(k.phone || k.address) && <div className="dz-para">{k.phone && <Zadzwon tel={k.phone} />}{k.address && <Prowadz adres={k.address} />}</div>}
      <section className="dz-blok"><h2>Zlecenia</h2>{!k.zlecenia.length ? <p className="card dz-pusto">Jeszcze żadnego.</p> : <ul className="card dz-lista zl-lista">{k.zlecenia.map(zlecenie)}</ul>}</section>
      <div className="dz-para"><Btn k="kl-of" cls="duzy ton" onClick={async () => { const r = await act('kl-of', 'oferta-nowa', { client_id: k.id }); if (r?.id) go('oferty', r.id); }}>Nowa oferta</Btn>
        <button type="button" className="btn duzy" onClick={() => setEdycja(true)}>Popraw dane</button></div>
      <Zwin tytul="Oferty" n={k.oferty.length}><ul className="dz-lista zl-lista">{k.oferty.map(o => { const jest = d.oferty.some(x => x.id === o.id);
        const tresc = <><b>{o.brutto ? zl(o.brutto, false) : 'Bez ceny'}</b>{jest && <Ikona n="dalej" s={20} />}<span className="opis">{duza(STATUS_OFERTY[o.status])}{o.nr ? `, nr ${o.nr}` : ''}, {dataPl(o.created_at)}</span></>;
        return <li key={o.id}>{jest ? <button type="button" className="zl-wiersz" onClick={() => go('oferty', o.id)}>{tresc}</button> : <div className="zl-wiersz">{tresc}</div>}</li>; })}</ul></Zwin>
      {d.owner && <UsunNaStale rodzaj="klient" id={k.id} tytul={`Usunąć klienta: ${k.name}?`} napis="Usuń klienta" ok="Klient usunięty" poUsunieciu={() => go('klienci')} />}
    </>}
  </div>;
}

function FormKlienta({ v, onDone }: { v: Dane; onDone: (id?: string) => void }) {
  const { act } = useP();
  const [f, setF] = useState<Dane>({ id: v.id, name: v.name, phone: v.phone, email: v.email, address: v.address, note: v.note, firma: v.firma });
  const [brak, setBrak] = useState(false);
  const imie = useRef<HTMLInputElement>(null);
  const zapisz = async () => {
    if (!f.name.trim()) { setBrak(true); imie.current?.focus(); return; }
    const r = await act('kl-zap', 'klient-zapisz', f, { ok: 'Zapisane' });
    if (r) onDone(r.id);
  };
  return <form className="zl-form" onSubmit={e => { e.preventDefault(); zapisz(); }}>
    <label className="fld">Imię i nazwisko albo firma<input ref={imie} className="in" value={f.name} aria-invalid={brak || undefined} onChange={e => { setBrak(false); setF({ ...f, name: e.target.value }); }} />{brak && <span className="bad" role="alert">Wpisz nazwisko albo nazwę firmy.</span>}</label>
    <label className="fld">Telefon<input className="in" inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
    <label className="fld">Adres<input className="in" value={f.address} onChange={e => setF({ ...f, address: e.target.value })} /></label>
    <label className="fld">E-mail<input className="in" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
    <OsobaFirma v={f.firma} set={firma => setF({ ...f, firma })} />
    <label className="fld">Notatka<textarea className="in" rows={3} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="np. dzwonić po 16" /></label>
    <div className="dz-para"><Btn k="kl-zap" cls="duzy pri" onClick={zapisz}>Zapisz</Btn><button type="button" className="btn duzy" onClick={() => onDone()}>Anuluj</button></div>
  </form>;
}
