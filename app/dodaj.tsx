'use client';
// Jeden przycisk „Dodaj” na każdym ekranie: najpierw pytanie, co się stało, potem od razu właściwy formularz.
import { useEffect, useState } from 'react';
import { ETAP_PL, useP, type Data, type Zlecenie } from './ui.tsx';
import { Ikona, type NazwaIkony } from './ikony.tsx';
import { ZadanieForm } from './zadania.tsx';
import { Dokumentacja } from './dokumentacja.tsx';

/** Duży wiersz z ikoną: menu „Dodaj” i ekran „Więcej”. */
export function Pozycja({ i, t, o, ile, onClick }: { i: NazwaIkony; t: string; o: string; ile?: number; onClick: () => void }) {
  return <button type="button" className="duza-poz" onClick={onClick}><span className="kwadrat"><Ikona n={i} s={24} /></span><span className="opis"><b>{t}</b><small>{o}</small></span>{ile ? <span className="ile">{ile}</span> : null}<Ikona n="dalej" s={18} /></button>;
}

const bezPl = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
function WybierzZlecenie({ d, onWybor }: { d: Data; onWybor: (z: Zlecenie) => void }) {
  const [q, setQ] = useState('');
  const slowa = bezPl(q).split(/\s+/).filter(Boolean), cyfry = q.replace(/\D/g, '');
  const lista = d.zlecenia.filter(z => z.stage !== 'anulowane' && (q || z.stage !== 'zamontowane'))
    .filter(z => (cyfry.length >= 3 && (z.client_phone ?? '').replace(/\D/g, '').includes(cyfry)) || slowa.every(w => bezPl(`${z.client_name ?? ''} ${z.title} ${z.address} ${z.nr}`).includes(w)));
  return <>
    <input className="in szukaj-duze" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Nazwisko, telefon, adres" aria-label="Szukaj zlecenia" />
    {!lista.length ? <p className="meta">Nikogo takiego nie ma na liście.</p> : <ul className="wybor">{lista.slice(0, 30).map(z =>
      <li key={z.id}><button type="button" onClick={() => onWybor(z)}><b>{z.client_name ?? `Zlecenie nr ${z.nr}`}</b><small>{[z.title, ETAP_PL[z.stage]].filter(Boolean).join(' · ')}</small></button></li>)}</ul>}
  </>;
}

type Krok = 'start' | 'oferta' | 'zadanie' | 'zdjecie';
export function Dodaj({ d, zamknij }: { d: Data; zamknij: () => void }) {
  const { act, go } = useP();
  const [krok, setKrok] = useState<Krok>('start');
  const [z, setZ] = useState<Zlecenie | null>(null);
  const [czeka, setCzeka] = useState(false);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') zamknij(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [zamknij]);
  const oferta = async (zl?: Zlecenie) => {
    if (czeka) return; setCzeka(true);
    const r = await act('dodaj-of', 'oferta-nowa', zl ? { order_id: zl.id, client_id: zl.client_id } : {});
    setCzeka(false);
    if (r?.id) { zamknij(); go('oferty', r.id); }
  };
  const tytul = { start: 'Co chcesz dodać?', oferta: 'Dla kogo ta oferta?', zadanie: 'Nowe zadanie', zdjecie: z ? z.client_name ?? `Zlecenie nr ${z.nr}` : 'Do którego zlecenia?' }[krok];
  return <>
    <div className="chg-back" onClick={zamknij} />
    <div className="dodaj" role="dialog" aria-modal="true" aria-label={tytul}>
      <div className="dodaj-g">{krok !== 'start' && <button className="ikb" aria-label="Wróć" onClick={() => z ? setZ(null) : setKrok('start')}><Ikona n="wroc" /></button>}
        <h2>{tytul}</h2><button className="ikb" aria-label="Zamknij" autoFocus onClick={zamknij}><Ikona n="x" /></button></div>
      {krok === 'start' && <>
        <div className="grupa">
          <Pozycja i="tel" t="Ktoś zadzwonił" o="Nowy klient pyta o rolety" onClick={() => { zamknij(); go('zlecenia', 'nowe'); }} />
          <Pozycja i="okno" t="Oferta" o="Mam wymiary, chcę policzyć cenę" onClick={() => setKrok('oferta')} />
          <Pozycja i="ok" t="Zadanie" o="Coś do zrobienia dla mnie albo ekipy" onClick={() => setKrok('zadanie')} />
          <Pozycja i="foto" t="Zdjęcie do zlecenia" o="Z pomiaru albo z montażu" onClick={() => setKrok('zdjecie')} />
        </div>
        <div className="podpowiedz"><Ikona n="czat" s={24} /><p><b>Szybciej głosówką</b>Nagraj botowi na Telegramie, na przykład: „Kowalska, salon, dwie rolety dzień-noc 120 na 150”.</p></div>
      </>}
      {krok === 'oferta' && <><button className="btn duzy ton w100" disabled={czeka} onClick={() => oferta()}><Ikona n="plus" s={20} />Nowy klient</button><p className="meta">albo wybierz zlecenie:</p><WybierzZlecenie d={d} onWybor={oferta} /></>}
      {krok === 'zadanie' && <ZadanieForm d={d} onDone={zamknij} />}
      {krok === 'zdjecie' && (z ? <Dokumentacja z={z} wpisy={null} ogr={false} tylkoNowy={ok => { zamknij(); if (ok) go('zlecenia', z.id); }} /> : <WybierzZlecenie d={d} onWybor={setZ} />)}
    </div>
  </>;
}

/** Dzwonek: pokazuje treść powiadomień. Przeczytane stają się dopiero po kliknięciu przycisku. */
export function Powiadomienia({ d }: { d: Data }) {
  const { act } = useP();
  const [otw, setOtw] = useState(false);
  const nowe = d.alerts.filter(a => !a.seen_at);
  if (!nowe.length) return null;
  return <>
    <button className="ikb dzwonek" aria-label={`Powiadomienia: ${nowe.length}`} aria-expanded={otw} onClick={() => setOtw(!otw)}><Ikona n="dzwonek" /><span>{nowe.length}</span></button>
    {otw && <><div className="chg-back" onClick={() => setOtw(false)} /><div className="dodaj" role="dialog" aria-modal="true" aria-label="Powiadomienia">
      <div className="dodaj-g"><h2>Powiadomienia</h2><button className="ikb" aria-label="Zamknij" onClick={() => setOtw(false)}><Ikona n="x" /></button></div>
      <ul className="wybor">{nowe.map(a => <li key={a.id} className="powiad"><b>{a.title}</b>{a.info?.blad && <p>Powód: {a.info.blad}</p>}{a.kind === 'blad_bota' && <p>Wyślij botowi tę wiadomość jeszcze raz albo wpisz to tutaj.</p>}<small>{new Date(a.created_at).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</small></li>)}</ul>
      <button className="btn duzy pri w100" onClick={async () => { if (await act('alerty', 'alert-widziane', {})) setOtw(false); }}>Przeczytane</button>
    </div></>}
  </>;
}
