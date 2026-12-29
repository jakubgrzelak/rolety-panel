'use client';
// Szkielet panelu: nagłówek z liczbami, zakładki, odświeżanie na żywo, loadery na przyciskach, podświetlenie zmian, dymki zamiast confirm().
// Wzorce wyciągnięte z CRM wizyt. Zakładki domenowe (zlecenia, kalendarz montaży, klienci) dopisz obok „Dziś”.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Btn, Spin, P, PoleLiczba, ROLE_OPIS, ROLE_PL, TZ, api, dzis, godz, kiedy, temu, useP, ustawFirme, zl, type Act, type Ask, type Data, type Gwarancja, type Proposal, type Tab, type Task } from './ui.tsx';
import { CennikTab, Klienci, Oferty, Zlecenia } from './rolety.tsx';
import { Dzis } from './dzis.tsx';
import { Znak } from './logo.tsx';
import { Galeria } from './galeria.tsx';
import { DZIAL, Powiazanie, ZadanieForm } from './zadania.tsx';

/** Dymek z pytaniem zamiast window.confirm(). „word” = trzeba wpisać słowo (np. USUŃ) przy nieodwracalnych. */
function AskBox({ a, close }: { a: Ask; close: () => void }) {
  const [w, setW] = useState('');
  return <>
    <div className="chg-back" onClick={close} />
    <div className="chg bottom" role="dialog" aria-modal="true">
      <div className="chg-head"><span className="chg-ic">?</span><span>{a.title}</span></div>
      {a.text && <p className="meta mt8">{a.text}</p>}
      {a.word && <input className="in mt8" value={w} onChange={e => setW(e.target.value)} placeholder={`Wpisz ${a.word}`} autoFocus />}
      <div className="row chg-act">
        <button className={'btn ' + (a.bad ? 'bad' : 'pri')} disabled={!!a.word && w !== a.word} onClick={() => { close(); a.onYes(); }}>{a.yes}</button>
        <button className="btn" onClick={close}>{a.no ?? 'Anuluj'}</button>
      </div>
    </div>
  </>;
}

function Skeleton() {
  return <div>
    <header className="top"><div className="bar"><div className="wm"><span className="sk" style={{ width: 160, height: 22 }} /></div></div>
      <div className="kpis">{[...Array(6)].map((_, i) => <div key={i} className="kpi"><b className="sk" style={{ width: 34, height: 26 }} /><span className="sk" style={{ width: 90, height: 12 }} /></div>)}</div></header>
    <nav className="tabs">{[...Array(4)].map((_, i) => <span key={i} className="tab"><span className="sk" style={{ width: 70, height: 14 }} /></span>)}</nav>
    <main className="main"><div className="card pad"><span className="sk" style={{ height: 120 }} /></div></main>
  </div>;
}

const IKONA: Partial<Record<Tab, string>> = { dzis: '📅', zlecenia: '🪟', klienci: '👤', zadania: '✅', cennik: '💰', propozycje: '📥', zespol: '👥', ustawienia: '⚙️' };

// ---------- panel ----------
export default function Panel() {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('dzis');
  const [sel, setSel] = useState<string | null>(null);
  const [toast, setToast] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [fresh, setFresh] = useState({ at: 0, fails: 0 });
  const prints = useRef<Map<string, string> | null>(null);
  const epoch = useRef(0);        // zmienia się przy każdej akcji: starsze odpowiedzi odpytywania są wyrzucane
  const inflight = useRef(0);

  const [wiecej, setWiecej] = useState(false);
  const niezapisane = useRef(false);
  const tu = useRef('#dzis');       // aktualne miejsce; „skad” w historii = miejsce, z którego przyszliśmy

  /** Przejście w panelu. Każde miejsce trafia do historii, więc „wstecz” w telefonie wraca do poprzedniego; powrót tam, skąd przyszliśmy, cofa historię. */
  const go = useCallback((t: Tab, id?: string) => {
    const cel = `#${t}${id ? '/' + id : ''}`;
    const idz = () => {
      setWiecej(false);
      if (cel === tu.current) return;
      const skad = tu.current;
      tu.current = cel; setTab(t); setSel(id ?? null);
      if (history.state?.skad === cel) history.back();
      else { history.pushState({ skad }, '', cel); scrollTo(0, 0); }
    };
    if (niezapisane.current && cel !== tu.current) setAsk({ title: 'Masz niezapisane zmiany w ofercie', text: 'Jeśli wyjdziesz teraz, zmiany przepadną.', yes: 'Wyjdź bez zapisu', no: 'Zostań', bad: true, onYes: () => { niezapisane.current = false; idz(); } });
    else idz();
  }, []);

  // zakładka i wybrany element w adresie (#oferty/<id>): odświeżenie strony i „wstecz” działają
  useEffect(() => {
    const read = () => {
      const cel = location.hash || '#dzis';
      if (cel === tu.current) return;
      if (niezapisane.current) {   // „wstecz” z niezapisaną ofertą: zostajemy i pytamy
        history.pushState({ skad: cel }, '', tu.current);
        const [t, id] = cel.slice(1).split('/');
        return go(t as Tab, id);
      }
      tu.current = cel; setWiecej(false); setAsk(null);
      const [t, id] = cel.slice(1).split('/');
      setTab(t as Tab); setSel(id || null);
    };
    read(); addEventListener('hashchange', read);
    const zamykanie = (e: BeforeUnloadEvent) => { if (niezapisane.current) e.preventDefault(); };
    addEventListener('beforeunload', zamykanie);
    return () => { removeEventListener('hashchange', read); removeEventListener('beforeunload', zamykanie); };
  }, [go]);
  // panel boczny (szczegóły) kończy się zawsze na dole ekranu: jego wysokość liczona od miejsca, gdzie się zaczyna
  useEffect(() => {
    let raf = 0;
    const fit = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      const s = document.querySelector<HTMLElement>('.side');
      if (s && getComputedStyle(s).position === 'sticky') document.documentElement.style.setProperty('--sidetop', Math.max(0, Math.round(s.getBoundingClientRect().top)) + 'px');
    }); };
    fit(); addEventListener('scroll', fit, { passive: true }); addEventListener('resize', fit);
    const mo = new MutationObserver(fit); mo.observe(document.body, { childList: true, subtree: true });
    return () => { removeEventListener('scroll', fit); removeEventListener('resize', fit); mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  // podświetlenie tego, co zmieniło się od ostatniego odświeżenia (np. nowa wiadomość z Telegrama w szkicu oferty)
  const firma = useRef('');
  const apply = useCallback((d: Data) => {
    // sesję przełączono na inną firmę w drugiej karcie: ta karta zaczyna od nowa, zamiast mieszać dane dwóch firm
    if (firma.current && firma.current !== d.user.org_id) { niezapisane.current = false; location.replace('/'); return; }
    firma.current = d.user.org_id; ustawFirme(d.user.org_id);
    const fp = new Map<string, string>([
      ...d.tasks.map(t => [t.id, `${t.title}|${t.done_at}`] as const), ...d.proposals.map(p => [p.id, p.status] as const),
      ...d.oferty.map(o => [o.id, o.updated_at] as const), ...d.zlecenia.map(z => [z.id, z.updated_at] as const),
    ]);
    if (prints.current) {
      const ch = new Set<string>();
      for (const [id, f] of fp) if (prints.current.get(id) !== f) ch.add(id);
      if (ch.size) { setFlash(ch); setTimeout(() => setFlash(new Set()), 2400); }
    }
    prints.current = fp;
    setData(d);
  }, []);

  const load = useCallback(async () => {
    const e = epoch.current;
    try {
      const r = await fetch('/api/panel', { cache: 'no-store' });
      if (r.status === 401) { location.href = '/login'; return; }
      if (!r.ok) throw new Error();
      const d = await r.json();
      if (e === epoch.current && inflight.current === 0) apply(d);
      setFresh({ at: Date.now(), fails: 0 });
    } catch { setFresh(f => ({ ...f, fails: f.fails + 1 })); }
  }, [apply]);

  // na żywo co 5 s, w tle co 30 s
  useEffect(() => {
    load();
    let bg = 0;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); else if (++bg % 6 === 0) load(); }, 5000);
    const v = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [load]);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); } }, [toast]);

  const act: Act = useCallback(async (key, action, payload, o) => {
    epoch.current++; inflight.current++;
    setBusy(b => new Set(b).add(key));
    try {
      const r = await api(action, payload);
      if (o?.ok) setToast({ t: o.ok });
      return r;
    } catch (e) {
      setToast({ t: (e as Error).message, bad: true });
      return null;
    } finally {
      inflight.current--;
      setBusy(b => { const n = new Set(b); n.delete(key); return n; });
      epoch.current++;
      await load();
    }
  }, [load]);

  if (!data) return <Skeleton />;
  const czeka = data.proposals.filter(p => p.status === 'czeka');
  const dzisiaj = data.tasks.filter(t => !t.done_at && t.day <= dzis());
  const alerty = data.alerts.filter(a => !a.seen_at);
  const szkice = data.oferty.filter(o => o.status === 'szkic');
  const bezOdp = data.oferty.filter(o => ['gotowa', 'wyslana'].includes(o.status));
  const wToku = data.zlecenia.filter(z => !['zamontowane', 'anulowane'].includes(z.stage));
  const doMontazu = data.zlecenia.filter(z => z.stage === 'gotowe_do_montazu');
  const live = fresh.fails < 2;
  const ogr = data.user.role === 'zaklad' || data.user.role === 'monter';
  const tabs = (ogr ? [['dzis', 'Dziś', 0, ''], ['zlecenia', 'Zlecenia', 0, '']] : [
    ['dzis', 'Dziś', dzisiaj.length, ''], ['zadania', 'Zadania', 0, ''], ['zlecenia', 'Zlecenia', szkice.length, 'w'], ['klienci', 'Klienci', 0, ''],
    ['cennik', 'Cennik', 0, ''], ...(czeka.length || tab === 'propozycje' ? [['propozycje', 'Do zatwierdzenia', czeka.length, 'w']] : []),
    ...(data.owner ? [['zespol', 'Zespół', 0, '']] : []), ['ustawienia', 'Ustawienia', 0, ''],
  ]) as [Tab, string, number, string][];
  // oferta nie ma już swojej zakładki: otwiera się jako strona w obrębie zleceń (#oferty/<id>)
  const wyloguj = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/login'; };
  const przelacz = (org_id: string) => {
    const idz = async () => { niezapisane.current = false; try { await api('firma-przelacz', { org_id }); location.replace('/'); } catch (e) { setToast({ t: (e as Error).message, bad: true }); } };
    if (niezapisane.current) setAsk({ title: 'Masz niezapisane zmiany w ofercie', text: 'Jeśli przełączysz firmę teraz, zmiany przepadną.', yes: 'Przełącz bez zapisu', no: 'Zostań', bad: true, onYes: idz });
    else idz();
  };
  // telefon: na dole tylko to, czego używa się co chwilę; reszta pod „Więcej”
  const naDole = tabs.filter(([k]) => ['dzis', 'zlecenia', 'klienci'].includes(k)), reszta = tabs.filter(([k]) => !['dzis', 'zlecenia', 'klienci'].includes(k));
  const widoczna = tab === 'oferty' && !ogr ? 'oferty' : tabs.some(([k]) => k === tab) ? tab : 'dzis';

  return (
    <P.Provider value={{ busy, act, ask: setAsk, toast: (t, bad) => setToast({ t, bad }), go, sel, niezapisane }}>
      <header className="top">
        <div className="bar">
          <div className="wm"><Znak /><span className="nm">{data.firmy.length > 1
            ? <select className="firma" aria-label="Firma" value={data.user.org_id} onChange={e => przelacz(e.target.value)}>{data.firmy.map(f => <option key={f.org_id} value={f.org_id}>{f.name}</option>)}</select>
            : data.settings.firm_name || data.user.org}<small>panel firmy</small></span></div>
          {data.settings.test_mode && <span className="tag">TRYB TESTOWY</span>}
          <div className="conn">
            <span className="ci live"><span className={'dot sm' + (live ? ' pulse' : ' off')} />{live ? 'na żywo' : 'brak połączenia'}</span>
            {alerty.length > 0 && <button className="hb" title={alerty[0].title} onClick={() => act('alerty', 'alert-widziane', {})}>🔔 {alerty.length}</button>}
            <span className="ci">{data.user.name || data.user.email}</span>
            <button className={'hb' + (ogr ? '' : ' hide-s')} onClick={wyloguj}>Wyloguj</button>
          </div>
        </div>
        {!ogr && <div className="kpis">
          <button className="kpi w" onClick={() => go('dzis')}><b className="num" key={'s' + szkice.length}>{szkice.length}</b><span>wycen w toku</span></button>
          <button className="kpi hl" onClick={() => go('dzis')}><b className="num" key={'b' + bezOdp.length}>{bezOdp.length}</b><span>ofert bez odpowiedzi</span></button>
          <div className="kpi"><b className="num">{zl(bezOdp.reduce((s, o) => s + (o.wyliczenie?.brutto ?? 0), 0), false)}</b><span>w ofertach czekających</span></div>
          <button className="kpi" onClick={() => go('zlecenia')}><b className="num" key={'z' + wToku.length}>{wToku.length}</b><span>zleceń w toku</span></button>
          <button className="kpi m" onClick={() => go('zlecenia')}><b className="num" key={'m' + doMontazu.length}>{doMontazu.length}</b><span>gotowe do montażu</span></button>
          <button className="kpi" onClick={() => go('dzis')}><b className="num" key={'d' + dzisiaj.length}>{dzisiaj.length}</b><span>zadań na dziś</span></button>
        </div>}
      </header>
      <nav className="tabs" role="tablist">
        {tabs.map(([k, l, n, c]) => <button key={k} className="tab" role="tab" aria-selected={widoczna === k || (widoczna === 'oferty' && k === 'zlecenia')} onClick={() => go(k)}>{l}{n > 0 && <span className={'n ' + c}>{n}</span>}</button>)}
      </nav>
      {widoczna === 'oferty' && <Oferty d={data} flash={flash} />}
      {widoczna === 'zlecenia' && <Zlecenia d={data} flash={flash} />}
      {widoczna === 'klienci' && <Klienci d={data} />}
      {widoczna === 'cennik' && <CennikTab d={data} />}
      {widoczna === 'zadania' && <ZadaniaTab data={data} flash={flash} />}
      {!['oferty', 'zlecenia', 'klienci', 'cennik', 'zadania'].includes(widoczna) && <main className="main">
        {widoczna === 'dzis' && <Dzis d={data} zadania={<Zadania data={data} flash={flash} />} />}
        {widoczna === 'propozycje' && <Propozycje data={data} flash={flash} />}
        {widoczna === 'zespol' && data.owner && <Zespol data={data} />}
        {widoczna === 'ustawienia' && <Ustawienia data={data} />}
      </main>}
      <nav className="dol" aria-label="Menu">
        {naDole.map(([k, l, n, c]) => <button key={k} aria-current={!wiecej && (widoczna === k || (widoczna === 'oferty' && k === 'zlecenia'))} onClick={() => go(k)}><i aria-hidden>{IKONA[k]}</i>{l}{n > 0 && <span className={'n ' + c}>{n}</span>}</button>)}
        {!ogr && <button aria-expanded={wiecej} aria-current={wiecej || reszta.some(([k]) => k === widoczna)} onClick={() => setWiecej(!wiecej)}><i aria-hidden>☰</i>Więcej{czeka.length > 0 && <span className="n w">{czeka.length}</span>}</button>}
      </nav>
      {wiecej && <><div className="chg-back dol-tlo" onClick={() => setWiecej(false)} />
        <div className="dol-wiecej" role="dialog" aria-label="Więcej">
          {reszta.map(([k, l, n, c]) => <button key={k} aria-current={widoczna === k} onClick={() => go(k)}><i aria-hidden>{IKONA[k]}</i>{l}{n > 0 && <span className={'n ' + c}>{n}</span>}</button>)}
          <button onClick={wyloguj}><i aria-hidden>🚪</i>Wyloguj</button>
        </div></>}
      {ask && <AskBox a={ask} close={() => setAsk(null)} />}
      <div className={'toast' + (toast ? ' on' : '') + (toast?.bad ? ' bad' : '')} role="status">{toast?.t}</div>
    </P.Provider>
  );
}

// ---------- Dziś: zadania (część zakładki „Dziś” dla właściciela i biura) ----------
/** Jeden wiersz zadania (Dziś i zakładka Zadania): tytuł + szary opis; „···” albo klik rozwija szczegóły i akcje. */
const krotkiDzien = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(',', '');
function WierszZadania({ t, data, flash }: { t: Task; data: Data; flash: Set<string> }) {
  const { act, ask, go } = useP();
  const [edycja, setEdycja] = useState(false);
  const [otwarte, setOtwarte] = useState(false);
  const ogr = data.user.role === 'zaklad' || data.user.role === 'monter';
  const dlaKogo = t.assignee_role ? DZIAL[t.assignee_role] ?? t.assignee_role : t.assignee_id === data.user.id ? 'Ty' : t.assignee_name;
  if (edycja) return <li className="zl-row"><ZadanieForm d={data} t={t} onDone={() => setEdycja(false)} /></li>;
  const zalegle = t.day < dzis() && !t.done_at, pilne = t.pilne && !t.done_at;
  const dot = t.order_id && t.zl_nr != null ? { k: 'zlecenia' as Tab, id: t.order_id, l: `Zlecenie ${t.zl_nr}${t.zl_klient ? ', ' + t.zl_klient : ''}` }
    : t.offer_id && !ogr ? { k: 'oferty' as Tab, id: t.offer_id, l: `Oferta ${t.of_nr ?? '(szkic)'}${t.of_klient ? ', ' + t.of_klient : ''}` } : null;
  const meta: React.ReactNode[] = [
    pilne && <b key="p" className="zl-pilne">pilne</b>,
    zalegle ? <b key="z" className="zl-late">zaległe od {krotkiDzien(t.day)}</b> : t.day !== dzis() && <span key="d">{krotkiDzien(t.day)}</span>,
    t.starts_at && <span key="g">{godz(t.starts_at)}</span>,
    (t.assignee_id || t.assignee_role) && (!ogr || t.assignee_role) && <span key="k">{ogr ? DZIAL[t.assignee_role!] : dlaKogo}</span>,
    dot && <button key="l" className="zl-link" onClick={e => { e.stopPropagation(); go(dot.k, dot.id); }}>{dot.l}</button>,
    t.done_at && t.done_name && <span key="w">zrobił(a): {t.done_name}</span>,
    !ogr && t.source === 'telegram' && <span key="s">z Telegrama</span>,
    !ogr && t.source === 'regula' && <span key="s">automatyczne</span>,
  ].filter(Boolean);
  return (
    <li className={'zl-row' + (t.done_at ? ' done' : '') + (pilne ? ' pilne' : '') + (otwarte ? ' open' : '') + (flash.has(t.id) ? ' flash' : '')}>
      <input type="checkbox" className="zl-cb" checked={!!t.done_at} onChange={e => act('t' + t.id, 'zadanie-odhacz', { id: t.id, done: e.target.checked })} aria-label="zrobione" />
      <div className="zl-body" onClick={() => setOtwarte(!otwarte)}>
        <div className="zl-t">{pilne && <span className="zl-dot" aria-hidden />}{t.title}</div>
        {meta.length > 0 && <div className="zl-m">{meta.map((m, i) => <span key={i}>{i > 0 && <span className="zl-sep"> · </span>}{m}</span>)}</div>}
        {otwarte && <div className="zl-more" onClick={e => e.stopPropagation()}>
          {t.note ? <p className="pre">{t.note}</p> : <p className="meta">Bez szczegółów.</p>}
          {!ogr && <div className="row">
            {!t.done_at && <button className="btn xs" onClick={() => setEdycja(true)}>Edytuj</button>}
            <button className="btn xs" onClick={() => ask({ title: `Usunąć „${t.title}”?`, yes: 'Usuń', bad: true, onYes: () => act('u' + t.id, 'zadanie-usun', { id: t.id }, { ok: 'Usunięte' }) })}>Usuń</button>
          </div>}
        </div>}
      </div>
      <button className="zl-menu" aria-label={otwarte ? 'zwiń' : 'szczegóły'} aria-expanded={otwarte} onClick={() => setOtwarte(!otwarte)}>···</button>
    </li>
  );
}

/** Licznik pilnych na dziś i zaległych (przy nagłówku). */
const LicznikPilnych = ({ lista }: { lista: Task[] }) => { const n = lista.filter(t => t.pilne && !t.done_at && t.day <= dzis()).length; return n > 0 ? <span className="pilne-licz">{n} {n < 5 ? 'pilne' : 'pilnych'}</span> : null; };

/** Filtr „dla kogo”: Wszystkie / Moje / osoby i działy, które mają zadania. */
function useFiltrKto(data: Data, lista: Task[]) {
  const [kto, setKto] = useState('wszyscy');
  const nazwa = (t: Task) => t.assignee_role ? DZIAL[t.assignee_role] ?? t.assignee_role : t.assignee_name ?? '?';
  const osoby = [...new Map(lista.filter(t => (t.assignee_id && t.assignee_id !== data.user.id) || t.assignee_role).map(t => [t.assignee_role ? 'rola:' + t.assignee_role : t.assignee_id!, nazwa(t)])).entries()];
  const pasuje = (t: Task) => kto === 'wszyscy' || (kto === 'moje' ? t.assignee_id === data.user.id || (!t.assignee_id && !t.assignee_role)
    : kto.startsWith('rola:') ? t.assignee_role === kto.slice(5) : t.assignee_id === kto);
  const krotko = (n: string) => n === 'cały zakład' ? 'Zakład' : n === 'wszyscy monterzy' ? 'Monterzy' : n === 'całe biuro' ? 'Biuro' : n.replace(/\s*\(.*\)$/, '');
  const chipy = (osoby.length > 0 || lista.some(t => t.assignee_id === data.user.id)) && <div className="zl-seg" role="tablist">
    <button role="tab" aria-selected={kto === 'wszyscy'} onClick={() => setKto('wszyscy')}>Wszystkie</button>
    <button role="tab" aria-selected={kto === 'moje'} onClick={() => setKto('moje')}>Moje</button>
    {osoby.map(([id, n]) => <button key={id} role="tab" aria-selected={kto === id} onClick={() => setKto(id)}>{krotko(n)}</button>)}
  </div>;
  return { pasuje, chipy };
}

function Zadania({ data, flash }: { data: Data; flash: Set<string> }) {
  const { go } = useP();
  const ogr = data.user.role === 'zaklad' || data.user.role === 'monter';
  const { pasuje, chipy } = useFiltrKto(data, data.tasks);
  const widoczne = data.tasks.filter(t => ogr || pasuje(t));
  const naDzis = widoczne.filter(t => t.day <= dzis() && !t.done_at).length;
  const dni = [...new Set(widoczne.filter(t => t.day > dzis()).map(t => t.day))].sort();
  const jutro = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
  const [wiecej, setWiecej] = useState(false);
  const LIMIT = 8;
  const naDzisLista = widoczne.filter(t => t.day <= dzis());
  return (
    <div className="card pad dz-sec zl">
      <div className="zl-head">
        <h3 className="h">{ogr ? 'Zadania dla Ciebie' : 'Zadania'}<span className="zl-count"> · {naDzis} na dziś</span><LicznikPilnych lista={widoczne} /></h3>
        {!ogr && chipy}
      </div>
      {!ogr && <ZadanieForm d={data} szybki />}
      {!widoczne.length ? <p className="meta mt8">{ogr ? 'Nikt nic Ci nie zlecił na dziś.' : 'Na dziś nic. Dodaj zadanie wyżej albo głosówką w Telegramie (np. „Marek, zajmij się dziś zleceniem Kowalskiego”).'}</p> : <>
        <ul className="zl-list">{(wiecej ? naDzisLista : naDzisLista.slice(0, LIMIT)).map(t => <WierszZadania key={t.id} t={t} data={data} flash={flash} />)}</ul>
        {naDzisLista.length > LIMIT && <button className="zl-all" style={{ margin: '8px 0 0' }} onClick={() => setWiecej(!wiecej)}>{wiecej ? 'Pokaż mniej' : `Pokaż jeszcze ${naDzisLista.length - LIMIT}`}</button>}
        {dni.map(d => <div key={d}><div className="zl-day">{d === jutro ? 'Jutro' : krotkiDzien(d)}</div>
          <ul className="zl-list">{widoczne.filter(t => t.day === d).map(t => <WierszZadania key={t.id} t={t} data={data} flash={flash} />)}</ul></div>)}
      </>}
      {!ogr && <button className="zl-all" onClick={() => go('zadania')}>Wszystkie zadania →</button>}
    </div>
  );
}

// ---------- zakładka Zadania: wszystkie otwarte + zrobione 14 dni, filtry, szukanie ----------
function ZadaniaTab({ data, flash }: { data: Data; flash: Set<string> }) {
  const [lista, setLista] = useState<Task[] | null>(null);
  const [rodzaj, setRodzaj] = useState<'otwarte' | 'pilne' | 'zalegle' | 'powiazane' | 'zrobione'>('otwarte');
  const [q, setQ] = useState('');
  // przeładowanie, gdy zmieniły się zadania w paczce panelu (odhaczenie, dodanie, odświeżenie na żywo)
  const odcisk = data.tasks.map(t => t.id + (t.done_at ?? '') + t.title + t.day + (t.pilne ? 1 : 0) + (t.order_id ?? '') + (t.offer_id ?? '') + (t.assignee_id ?? '') + (t.assignee_role ?? '')).join('|');
  useEffect(() => { api('zadania-wszystkie', {}).then(setLista).catch(() => setLista([])); }, [odcisk]);
  const wszystkie = lista ?? [];
  const { pasuje, chipy } = useFiltrKto(data, wszystkie);
  const slowa = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pokaz = wszystkie.filter(t => pasuje(t)
    && (rodzaj === 'zrobione' ? !!t.done_at : !t.done_at)
    && (rodzaj !== 'pilne' || t.pilne) && (rodzaj !== 'zalegle' || t.day < dzis()) && (rodzaj !== 'powiazane' || !!(t.order_id || t.offer_id))
    && slowa.every(w => [t.title, t.note, t.zl_klient, t.of_klient, t.assignee_name, t.zl_nr, t.of_nr].join(' ').toLowerCase().includes(w)));
  const otwarte = wszystkie.filter(t => !t.done_at);
  const ile = { otwarte: otwarte.length, pilne: otwarte.filter(t => t.pilne).length, zalegle: otwarte.filter(t => t.day < dzis()).length, powiazane: otwarte.filter(t => t.order_id || t.offer_id).length, zrobione: wszystkie.length - otwarte.length };
  const jutro = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
  const tydzien = new Date(Date.now() + 7 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
  const grupy: [string, Task[]][] = rodzaj === 'zrobione' ? [['Zrobione w ostatnich 14 dniach', pokaz]] : [
    ['Zaległe', pokaz.filter(t => t.day < dzis())], ['Dziś', pokaz.filter(t => t.day === dzis())], ['Jutro', pokaz.filter(t => t.day === jutro)],
    ['Ten tydzień', pokaz.filter(t => t.day > jutro && t.day <= tydzien)], ['Później', pokaz.filter(t => t.day > tydzien)]];
  const ETYK = { otwarte: 'Otwarte', pilne: 'Pilne', zalegle: 'Zaległe', powiazane: 'Ze zleceniem / ofertą', zrobione: 'Zrobione' } as const;
  return <main className="main">
    <div className="card pad dz-sec">
      <h3 className="h">Nowe zadanie</h3>
      <ZadanieForm d={data} szybki />
    </div>
    <div className="card pad dz-sec mt12">
      <div className="row between wrap">
        <h3 className="h">Zadania<LicznikPilnych lista={wszystkie} /></h3>
        <input className="in sm" style={{ maxWidth: 280 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj: tytuł, klient, nr" aria-label="szukaj zadań" />
      </div>
      <div className="filters mt8">{(Object.keys(ETYK) as (keyof typeof ETYK)[]).map(r => <button key={r} className="chip" aria-pressed={rodzaj === r} onClick={() => setRodzaj(r)}>{ETYK[r]}{ile[r] > 0 && <span className="n">{ile[r]}</span>}</button>)}</div>
      {chipy && <div className="mt8">{chipy}</div>}
      {!lista ? <span className="sk" style={{ height: 120 }} /> : !pokaz.length ? <p className="meta mt12">Nic tu nie ma{q ? ' dla tego wyszukiwania' : ''}.</p>
        : grupy.filter(([, l]) => l.length).map(([n, l]) => <div key={n}><h3 className={'sec' + (n === 'Zaległe' ? ' late' : '')}>{n} <span className="meta">{l.length}</span></h3>
          <ul className="zl-list">{l.map(t => <WierszZadania key={t.id} t={t} data={data} flash={flash} />)}</ul></div>)}
    </div>
  </main>;
}

// ---------- Do zatwierdzenia: propozycje z Telegrama ----------
const AKCJA: Record<string, string> = { zadanie: 'Zadanie', notatka: 'Notatka', status: 'Zmiana statusu', dokumentacja: 'Dokumentacja', zapytanie: 'Nowe zapytanie', termin: 'Termin', dane_klienta: 'Dane klienta', zadanie_zmien: 'Zmiana zadania', ustawienie: 'Ustawienia firmy' };
const ZRODLO: Record<string, string> = { glos: '🎙 głosówka', tekst: '💬 tekst', zdjecie: '📷 zdjęcie', panel: 'panel' };
const STATUS: Record<string, [string, string]> = { czeka: ['czeka', 's-oczekuje'], zatwierdzona: ['zatwierdzona', 's-potwierdzona'], odrzucona: ['odrzucona', 's-odwolana'], blad: ['błąd', 's-brak_odpowiedzi'] };

function Propozycje({ data, flash }: { data: Data; flash: Set<string> }) {
  const { act } = useP();
  const [all, setAll] = useState(false);
  const list = data.proposals.filter(p => all || p.status === 'czeka');
  return <>
    <div className="filters">
      <button className="chip" aria-pressed={!all} onClick={() => setAll(false)}>Czekają</button>
      <button className="chip" aria-pressed={all} onClick={() => setAll(true)}>Ostatnie 14 dni</button>
    </div>
    {!list.length ? <div className="card"><div className="empty"><b>Nic nie czeka</b>Propozycje pojawią się tu, gdy szef wyśle głosówkę, tekst albo zdjęcie do bota.</div></div> :
      <div className="cards">
        {list.map(p => {
          const d = p.data ?? {};
          const [st, sc] = STATUS[p.status];
          return (
            <article key={p.id} className={'card pad prop a-' + p.action + (flash.has(p.id) ? ' flash' : '')}>
              <div className="row between">
                <span><span className="pill s-oczekuje">{AKCJA[p.action] ?? p.action}</span> <span className={'pill ' + sc}>{st}</span></span>
                <span className="meta">{[ZRODLO[p.input_kind], p.author, temu(p.created_at)].filter(Boolean).join(' · ')}</span>
              </div>
              <p className="big mt8">{d.tytul ?? p.summary}</p>
              <div className="meta">
                {(d.dla || d.pilne) && <div>{d.pilne && <span className="pill s-pilne">pilne</span>} {d.dla && <>👤 dla: <b>{d.dla}</b></>}</div>}
                {d.termin_iso && <div>🕒 {kiedy(d.termin_iso)}{d.termin_dokladny ? '' : ' (orientacyjnie)'}</div>}
                {(d.klient?.imie_nazwisko || d.klient?.adres || d.klient?.telefon) && <div>👤 {[d.klient.imie_nazwisko, d.klient.telefon, d.klient.adres].filter(Boolean).join(', ')}</div>}
                {d.kwota_zl != null && <div>💰 {new Intl.NumberFormat('pl-PL').format(d.kwota_zl)} zł</div>}
                {d.zadania?.filter((z: any) => z?.tytul).length > 1 && <ol className="mt6">{d.zadania.filter((z: any) => z?.tytul).map((z: any, i: number) => <li key={i}>{z.pilne && <span className="pill s-pilne">pilne</span>} {z.tytul}{z.dla ? ` · 👤 ${z.dla}` : ''}{z.termin_iso ? ` · 🕒 ${kiedy(z.termin_iso)}` : ''}{z.opis ? <span className="meta"> – {z.opis}</span> : null}</li>)}</ol>}
                {d.pozycje?.length > 0 && <ul className="mt6">{d.pozycje.map((x: any, i: number) => <li key={i}>{x.ilosc ? x.ilosc + '× ' : ''}{x.nazwa}{x.wymiary ? ` (${x.wymiary})` : ''}{x.uwagi ? ` – ${x.uwagi}` : ''}</li>)}</ul>}
                {d.kogo && <div>👤 {d.kogo}</div>}
                {d.wybrane_zadania?.map((z: any) => <div key={z.id}>• {z.tytul}</div>)}
                {d.zmiany?.map((z: any) => <div key={z.co}>{z.co}: {z.przed || '(puste)'} → <b>{z.po}</b></div>)}
                {d.opis && <p className="pre mt6">{d.opis}</p>}
              </div>
              {p.photo_ids.length > 0 && <Galeria className="thumbs mt8" alt="zdjęcie z Telegrama" urls={p.photo_ids.map(id => data.zdjecia[id])} />}
              {p.input_text && <details className="mt8"><summary className="meta">Oryginalna wiadomość</summary><p className="bubble pre">{p.input_text}</p></details>}
              {p.status === 'czeka' && p.action === 'dokumentacja' ? <WyborZlecenia p={p} data={data} /> : p.status === 'czeka' ? <div className="row mt12">
                <Btn k={'ok' + p.id} cls="pri" onClick={() => act('ok' + p.id, 'propozycja', { id: p.id, zatwierdz: true }, { ok: 'Zatwierdzone' })}>✓ Zatwierdź</Btn>
                <Btn k={'no' + p.id} onClick={() => act('no' + p.id, 'propozycja', { id: p.id, zatwierdz: false }, { ok: 'Odrzucone' })}>Odrzuć</Btn>
              </div> : <p className="meta mt8">{p.decided_by} · {p.decided_at && temu(p.decided_at)}{p.error && <span className="bad"> · {p.error}</span>}</p>}
            </article>
          );
        })}
      </div>}
  </>;
}

/** Zdjęcie z bota, przy którym nie wiadomo było, którego zlecenia dotyczy. */
function WyborZlecenia({ p, data }: { p: Proposal; data: Data }) {
  const { act } = useP();
  const [zl, setZl] = useState('');
  return <div className="row mt12">
    <select className="in auto" aria-label="Zlecenie" value={zl} onChange={e => setZl(e.target.value)}><option value="">Do którego zlecenia?</option>
      {data.zlecenia.filter(z => z.stage !== 'anulowane').map(z => <option key={z.id} value={z.id}>{z.client_name ?? 'bez klienta'} · nr {z.nr} · {z.title}</option>)}</select>
    <Btn k={'ok' + p.id} cls="pri" disabled={!zl} onClick={() => act('ok' + p.id, 'dok-przypisz', { id: p.id, order_id: zl }, { ok: 'Zapisane w zleceniu' })}>Zapisz</Btn>
    <Btn k={'no' + p.id} onClick={() => act('no' + p.id, 'propozycja', { id: p.id, zatwierdz: false }, { ok: 'Pominięte' })}>Pomiń</Btn>
  </div>;
}

// ---------- Zespół (tylko właściciel) ----------
function Zespol({ data }: { data: Data }) {
  const { act, ask } = useP();
  const [f, setF] = useState({ name: '', email: '', role: 'biuro' });
  const [link, setLink] = useState<{ who: string; url: string } | null>(null);
  const show = (who: string, token?: string) => token && setLink({ who, url: `${location.origin}/haslo?t=${token}` });
  return <div className="card pad">
    <h3 className="mt0">Zespół</h3>
    {link && <div className="note info">Link do ustawienia hasła dla {link.who} (jednorazowy, 7 dni). Wyślij go tej osobie:<pre className="wrap">{link.url}</pre>
      <button className="btn sm" onClick={() => navigator.clipboard.writeText(link.url)}>Kopiuj</button></div>}
    <table className="mt8 zesp"><thead><tr><th>Osoba</th><th>Rola</th><th>Ostatnio</th><th /></tr></thead><tbody>
      {data.team.map(m => <tr key={m.id}>
        <td><b>{m.name || '—'}</b><small>{m.email}</small></td>
        <td><select className="in" value={m.role} disabled={m.id === data.user.id} onChange={e => act('r' + m.id, 'zespol-rola', { id: m.id, role: e.target.value }, { ok: 'Zmienione' })}>
          {Object.entries(ROLE_PL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
        <td className="meta">{m.last_login ? temu(m.last_login) : m.link_valid_to ? 'czeka na hasło' : 'nigdy'}</td>
        <td className="row">{m.id !== data.user.id && <>
          {!m.z_innej_firmy && <Btn k={'l' + m.id} cls="xs" onClick={async () => show(m.name || m.email, (await act('l' + m.id, 'zespol-link', { id: m.id }))?.token)}>Nowy link</Btn>}
          <button className="btn xs bad" onClick={() => ask({ title: `Odebrać dostęp: ${m.name || m.email}?`, yes: 'Usuń dostęp', bad: true, onYes: () => act('d' + m.id, 'zespol-usun', { id: m.id }, { ok: 'Usunięto' }) })}>Usuń</button>
        </>}</td>
      </tr>)}
    </tbody></table>
    <h3 className="sec">Dodaj osobę</h3>
    <div className="row">
      <input className="in" style={{ maxWidth: 180 }} placeholder="Imię" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
      <input className="in" style={{ maxWidth: 240 }} placeholder="E-mail" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
      <select className="in" style={{ maxWidth: 230 }} value={f.role} onChange={e => setF({ ...f, role: e.target.value })}>{Object.entries(ROLE_PL).map(([k, l]) => <option key={k} value={k}>{l} ({ROLE_OPIS[k]})</option>)}</select>
      <Btn k="add" cls="pri" onClick={async () => { const r = await act('add', 'zespol-dodaj', f, { ok: 'Dodano' }); if (r) { show(f.name, r.token); setF({ name: '', email: '', role: 'biuro' }); } }}>Dodaj</Btn>
    </div>
  </div>;
}

// ---------- Ustawienia: Telegram, tryb testowy, AI ----------
function Ustawienia({ data }: { data: Data }) {
  const { act, ask } = useP();
  const [kod, setKod] = useState<{ code: string; wazny_do: string } | null>(null);
  const s = data.settings;
  return <div className="cards">
    <div className="card pad">
      <h3 className="mt0">Telegram</h3>
      <p className="meta">Połącz swój Telegram z kontem: wtedy głosówki, tekst i zdjęcia wysłane do bota zamienią się w propozycje do zatwierdzenia.</p>
      {data.telegram_inna_firma && !kod && <div className="note info">Twój Telegram pisze teraz do firmy <b>{data.telegram_inna_firma}</b>. <Btn k="tgt" cls="xs" onClick={() => act('tgt', 'telegram-tutaj', {}, { ok: 'Telegram pisze teraz do tej firmy' })}>Przenieś tutaj</Btn></div>}
      {data.telegram_inna_firma ? null : kod ? <div className="note info">Wyślij botowi ten kod (ważny do {godz(kod.wazny_do)}): <b className="big">{kod.code}</b></div>
        : <Btn k="kod" cls="pri" onClick={async () => setKod(await act('kod', 'telegram-kod', {}))}>Połącz Telegram</Btn>}
      {data.chats.length > 0 && <ul className="mt12">{data.chats.map(c => <li key={c.chat_id} className="row between">
        <span>{c.tg_name || '—'} → {c.name || c.email} <span className="meta">od {kiedy(c.created_at)}</span></span>
        {data.owner && <button className="btn xs" onClick={() => ask({ title: 'Odłączyć ten Telegram?', yes: 'Odłącz', bad: true, onYes: () => act('x' + c.chat_id, 'telegram-odlacz', { chat_id: c.chat_id }, { ok: 'Odłączono' }) })}>Odłącz</button>}
      </li>)}</ul>}
    </div>
    {data.owner && <FirmaOferta data={data} />}
    {data.owner && <Gwarancje key={JSON.stringify(data.settings.gwarancje)} zapisane={data.settings.gwarancje} />}
    {data.owner && <div className="card pad">
      <h3 className="mt0">Firma</h3>
      <label className="chk"><input type="checkbox" checked={s.test_mode} onChange={e => act('tm', 'ustawienia', { test_mode: e.target.checked }, { ok: 'Zapisane' })} /> Tryb testowy (nic nie wychodzi do klientów)</label>
      <label className="chk mt8"><input type="checkbox" checked={s.ai_enabled} onChange={e => act('ai', 'ustawienia', { ai_enabled: e.target.checked }, { ok: 'Zapisane' })} /> AI włączone (bot i podpowiedzi)</label>
    </div>}
    {data.owner && s.narzedzia_test && <SprawdzianBota />}
    {data.owner && s.narzedzia_test && <FirmaDemo />}
  </div>;
}

// ---------- sprawdzian bota: scenariusze na prawdziwym AI, bez zapisu danych ----------
type Scen = { id: string; grupa: string; tytul: string; opis: string; rodzaj: string; tekst: string; zdjecie: boolean };
type WynikScen = { ok: boolean; problemy: string[]; podsumowanie: string; pytanie: string | null; sekundy: number; pozycje: string[]; koszt?: number | null } | 'trwa' | null;
/** Koszt w $: pierwszy test po przerwie zapisuje cennik w pamięci AI na godzinę, kolejne tylko go czytają. */
const MODELE_SPR = [
  { id: 'claude-sonnet-5-6', nazwa: 'Sonnet (obecny)', pierwszy: 0.11, kolejny: 0.01 },
  { id: 'claude-opus-5-5', nazwa: 'Opus (droższy)', pierwszy: 0.22, kolejny: 0.02 },
];
const testow = (n: number) => n + (n === 1 ? ' test' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? ' testy' : ' testów');
const usd = (x: number) => x.toFixed(2).replace('.', ',') + ' $';
function SprawdzianBota() {
  const { ask } = useP();
  const [lista, setLista] = useState<Scen[] | null>(null);
  const [zazn, setZazn] = useState<Set<string>>(new Set());
  // wyniki osobno dla każdego modelu, żeby dało się je porównać; przełącznik zablokowany w trakcie
  const [model, setModel] = useState(MODELE_SPR[0].id);
  const [wyniki, setWyniki] = useState<Record<string, Record<string, WynikScen>>>({});
  const [ostatni, setOstatni] = useState<Record<string, number>>({});   // kiedy model ostatnio odpowiedział
  const [bieg, setBieg] = useState<string[] | null>(null);
  const [otw, setOtw] = useState<string | null>(null);
  const [blad, setBlad] = useState('');
  // sama lista nic nie kosztuje: AI rusza dopiero po kliknięciu „Sprawdź”
  const wczytaj = useCallback(() => { setBlad(''); api('bot-test-lista', {}).then(setLista).catch(e => setBlad((e as Error).message)); }, []);
  useEffect(() => { wczytaj(); }, [wczytaj]);
  const wyn = wyniki[model] ?? {};
  const setWyn = (f: (w: Record<string, WynikScen>) => Record<string, WynikScen>) => setWyniki(a => ({ ...a, [model]: f(a[model] ?? {}) }));
  const jeden = async (id: string) => {
    setWyn(w => ({ ...w, [id]: 'trwa' }));
    try { const r = await api('bot-test', { id, model }); setWyn(w => ({ ...w, [id]: r })); if (r.koszt != null) setOstatni(o => ({ ...o, [model]: Date.now() })); }
    catch (e) { setWyn(w => ({ ...w, [id]: { ok: false, problemy: [(e as Error).message], podsumowanie: '', pytanie: null, sekundy: 0, pozycje: [] } })); }
  };
  const pusc = async (ids: string[]) => {
    if (bieg || !ids.length) return;
    setBieg(ids);
    setWyn(w => ({ ...w, ...Object.fromEntries(ids.map(id => [id, null])) }));
    const kolejka = [...ids];
    await jeden(kolejka.shift()!);   // sam: zapisuje cennik w cache AI, reszta czyta go za ułamek ceny
    await Promise.all([0, 1, 2].map(async () => { for (let id = kolejka.shift(); id; id = kolejka.shift()) await jeden(id); }));
    setBieg(null);
  };
  const m = MODELE_SPR.find(x => x.id === model)!;
  const koszt = (n: number) => 'ok. ' + usd((Date.now() - (ostatni[model] ?? 0) < 55 * 60_000 ? m.kolejny : m.pierwszy) + (n - 1) * m.kolejny);
  const gotowe = (w: Record<string, WynikScen>) => Object.values(w).filter(x => x && x !== 'trwa') as Exclude<WynikScen, 'trwa' | null>[];
  const suma = (id: string) => {
    const w = gotowe(wyniki[id] ?? {});
    return w.length ? `${w.filter(x => x.ok).length}/${w.length} zaliczone, ${usd(w.reduce((s, x) => s + (x.koszt ?? 0), 0))}, śr. ${(w.reduce((s, x) => s + x.sekundy, 0) / w.length).toFixed(1).replace('.', ',')} s` : 'jeszcze nie sprawdzony';
  };
  const zaznacz = (ids: string[], tak: boolean) => setZazn(z => { const n = new Set(z); for (const id of ids) if (tak) n.add(id); else n.delete(id); return n; });
  const wybrane = lista?.filter(x => zazn.has(x.id)).map(x => x.id) ?? [];
  const zle = Object.entries(wyn).filter(([, w]) => w && w !== 'trwa' && !w.ok).map(([id]) => id);
  const zrobBieg = bieg?.filter(id => wyn[id] && wyn[id] !== 'trwa').length ?? 0;
  const grupy = [...new Set(lista?.map(x => x.grupa))];
  return <div className="card pad">
    <h3 className="mt0">Sprawdzian bota</h3>
    <p className="meta">Przykładowe wiadomości puszczone przez prawdziwe AI. Nic nie zapisuje w danych firmy. Płacisz tylko za testy, które puścisz: pierwszy po godzinnej przerwie kosztuje {'ok. ' + usd(m.pierwszy)}, każdy następny {'ok. ' + usd(m.kolejny)}.</p>
    <div className="zl-seg mt8" role="tablist" aria-label="Model AI do sprawdzenia">{MODELE_SPR.map(x => <button key={x.id} type="button" role="tab" aria-selected={x.id === model} disabled={!!bieg} onClick={() => setModel(x.id)}>{x.nazwa}</button>)}</div>
    <p className="meta mt6">Wybór modelu działa tylko tutaj, bot na Telegramie się nie zmienia.</p>
    {MODELE_SPR.some(x => gotowe(wyniki[x.id] ?? {}).length > 0) && <p className="meta mt6">{MODELE_SPR.map(x => <span key={x.id} style={{ display: 'block' }}>{x.nazwa}: {suma(x.id)}</span>)}</p>}
    {blad && <div className="note bad mt10">{blad} <button className="btn xs" onClick={wczytaj}>Spróbuj ponownie</button></div>}
    {!lista && !blad && <p className="meta mt10">Wczytuję listę testów…</p>}
    {lista && <div className="spr-g mt12">{grupy.map(g => {
      const testy = lista.filter(x => x.grupa === g), ids = testy.map(x => x.id);
      const ile = ids.filter(id => zazn.has(id)).length;
      const w = gotowe(Object.fromEntries(ids.map(id => [id, wyn[id]])));
      const dobre = w.filter(x => x.ok).length;
      return <details key={g}>
        <summary>
          <input type="checkbox" className="zl-cb" checked={ile === ids.length} disabled={!!bieg} ref={el => { if (el) el.indeterminate = ile > 0 && ile < ids.length; }}
            onClick={e => e.stopPropagation()} onChange={() => zaznacz(ids, ile < ids.length)} aria-label={`Zaznacz grupę: ${g}`} />
          <b>{g}</b>
          {w.length > 0 ? <span className={'pill ' + (dobre === w.length ? 'st-gotowa' : 'st-odrzucona')}>{dobre}/{w.length} zaliczone</span> : <span className="meta">{testow(ids.length)}</span>}
        </summary>
        <ul className="spr">{testy.map(x => {
          const w = wyn[x.id], czeka = !!bieg?.includes(x.id) && w === null;
          return <li key={x.id} className={w && w !== 'trwa' ? (w.ok ? 'ok' : 'zle') : ''}>
            <div className="spr-w">
              <input type="checkbox" className="zl-cb" checked={zazn.has(x.id)} disabled={!!bieg} onChange={e => zaznacz([x.id], e.target.checked)} aria-label={`Zaznacz: ${x.tytul}`} />
              <button type="button" className="lnk spr-h" aria-expanded={otw === x.id} onClick={() => setOtw(otw === x.id ? null : x.id)}>
                <span>{x.tytul}</span>
                {w && w !== 'trwa' && <span className={'spr-s ' + (w.ok ? 'ok' : 'zle')}>{w.ok ? '✓ zaliczony' : '✕ niezaliczony'}</span>}
              </button>
              <button type="button" className="btn xs" disabled={!!bieg} onClick={() => pusc([x.id])} aria-label={`Sprawdź tylko: ${x.tytul}`}>{w === 'trwa' ? <><Spin />Trwa</> : czeka ? 'Czeka' : w ? 'Powtórz' : 'Sprawdź'}</button>
            </div>
            {w && w !== 'trwa' && !w.ok && <ul className="spr-p">{w.problemy.map((p, i) => <li key={i}>{p}</li>)}</ul>}
            {otw === x.id && <div className="spr-d">
              <p className="meta">{x.opis}</p>
              {x.zdjecie && <img src="/sprawdzian/kartka-pomiar.jpg" alt="Kartka z pomiaru" className="spr-img" />}
              <p><span className="meta">{x.rodzaj === 'glos' ? '🎤 Głosówka' : x.rodzaj === 'zdjecie' ? '📷 Zdjęcie z podpisem' : '✍️ Tekst'}:</span> „{x.tekst}”</p>
              {w && w !== 'trwa' && <>
                <p><span className="meta">Bot zrozumiał:</span> {w.podsumowanie}{w.pytanie ? <><br /><span className="meta">Pyta:</span> {w.pytanie}</> : null}</p>
                {w.pozycje.length > 0 && <ul className="poz">{w.pozycje.map((p, i) => <li key={i}>{p}</li>)}</ul>}
                <p className="meta">{String(w.sekundy).replace('.', ',')} s{w.koszt != null ? `, ${w.koszt.toFixed(3).replace('.', ',')} $` : ''}</p>
              </>}
            </div>}
          </li>;
        })}</ul>
      </details>;
    })}</div>}
    {lista && <div className="spr-bar">
      {bieg ? <button type="button" className="btn pri" disabled><Spin />Sprawdzam… {zrobBieg}/{bieg.length}</button>
        : <button type="button" className="btn pri" disabled={!wybrane.length} onClick={() => pusc(wybrane)}>{wybrane.length ? `Sprawdź ${testow(wybrane.length)}, ${koszt(wybrane.length)}` : 'Zaznacz testy'}</button>}
      {!bieg && wybrane.length > 0 && <button type="button" className="btn" onClick={() => setZazn(new Set())}>Odznacz</button>}
      {!bieg && !wybrane.length && zle.length > 0 && <button type="button" className="btn" onClick={() => pusc(zle)}>Powtórz niezaliczone ({zle.length})</button>}
      {!bieg && !wybrane.length && <button type="button" className="btn" onClick={() => ask({ title: 'Puścić cały sprawdzian?', text: `${testow(lista.length)}, ${koszt(lista.length)}. Trwa 1–2 minuty.`, yes: 'Puść cały', onYes: () => { pusc(lista.map(x => x.id)); } })}>Puść cały</button>}
    </div>}
  </div>;
}

// ---------- firma demo do pokazów ----------
type StanDemo = { jest: false } | { jest: true; toDemo: boolean; loginy: { email: string; role: string; name: string }[]; telegramWDemo: boolean; mamTelegram: boolean };
function FirmaDemo() {
  const { act, ask } = useP();
  const [st, setSt] = useState<StanDemo | null>(null);
  const [haslo, setHaslo] = useState('');
  const odswiez = useCallback(() => api('demo-stan', {}).then(setSt).catch(() => setSt({ jest: false })), []);
  useEffect(() => { odswiez(); }, [odswiez]);
  if (!st) return null;
  if (!st.jest) return <div className="card pad">
    <h3 className="mt0">Firma demo (do pokazów)</h3>
    <p className="meta">Osobna firma z przykładowym cennikiem, klientami i zleceniami na każdym etapie (pomiary dziś, montaż dziś, produkcja…). Twoje prawdziwe dane zostają nietknięte.</p>
    <Btn k="demo" cls="pri" onClick={async () => { const r = await act('demo', 'demo-utworz', {}, { ok: 'Firma demo gotowa' }); if (r) { setHaslo(r.haslo); odswiez(); } }}>Utwórz firmę demo</Btn>
  </div>;
  if (st.toDemo) return <div className="card pad">
    <h3 className="mt0">To jest firma demo</h3>
    <p className="meta">Po pokazie przywróć dane do stanu początkowego (daty liczą się od dziś).</p>
    <Btn k="dres" cls="pri" onClick={() => ask({ title: 'Wyczyścić demo i wgrać dane od nowa?', yes: 'Resetuj', onYes: async () => { await act('dres', 'demo-reset', {}, { ok: 'Demo zresetowane' }); location.reload(); } })}>Resetuj demo</Btn>
  </div>;
  return <div className="card pad">
    <h3 className="mt0">Firma demo (do pokazów)</h3>
    <p className="meta">Zaloguj się w drugiej przeglądarce albo oknie prywatnym. Jedno hasło do wszystkich trzech kont.</p>
    <ul className="kvl">{st.loginy.map(l => <li key={l.email}><span className="meta">{ROLE_PL[l.role as keyof typeof ROLE_PL] ?? l.role}:</span> <b>{l.email}</b></li>)}</ul>
    {haslo ? <div className="note info mt8">Hasło (zapisz, nie pokażę go drugi raz): <b className="big">{haslo}</b></div>
      : <button className="btn xs mt6" onClick={async () => { const r = await act('dpw', 'demo-haslo', {}); if (r) setHaslo(r.haslo); }}>Nowe hasło do demo</button>}
    <h4 className="mt12">Telegram na czas pokazu</h4>
    {st.telegramWDemo
      ? <><p className="meta">Twój Telegram pisze teraz do <b>firmy demo</b>.</p>
        <Btn k="dtg" cls="pri" onClick={async () => { await act('dtg', 'demo-telegram', { naDemo: false }, { ok: 'Telegram wrócił do firmy' }); odswiez(); }}>Wróć Telegramem do firmy</Btn></>
      : <><p className="meta">Przełącz, a głosówki i zdjęcia trafią do demo zamiast do prawdziwej firmy.</p>
        <Btn k="dtg" disabled={!st.mamTelegram} onClick={async () => { await act('dtg', 'demo-telegram', { naDemo: true }, { ok: 'Telegram pisze do demo' }); odswiez(); }}>Przełącz Telegram na demo</Btn>
        {!st.mamTelegram && <span className="meta"> najpierw połącz Telegram (wyżej)</span>}</>}
    <div className="row mt12">
      <Btn k="dres" onClick={() => ask({ title: 'Wyczyścić demo i wgrać dane od nowa?', yes: 'Resetuj', onYes: () => act('dres', 'demo-reset', {}, { ok: 'Demo zresetowane' }) })}>Resetuj demo</Btn>
    </div>
  </div>;
}

// ---------- gwarancja na ofercie ----------
type GwarWiersz = { nazwa: string; lata: number | null; kiedy: Gwarancja['kiedy'] };
function Gwarancje({ zapisane }: { zapisane: Gwarancja[] }) {
  const { act } = useP();
  const [l, setL] = useState<GwarWiersz[]>(zapisane);
  const zm = JSON.stringify(l) !== JSON.stringify(zapisane);
  const set = (i: number, p: Partial<GwarWiersz>) => setL(l.map((x, j) => j === i ? { ...x, ...p } : x));
  return <div className="card pad">
    <h3 className="mt0">Gwarancja na ofercie</h3>
    <p className="meta">Wyróżniona w PDF pod kwotą do zapłaty i dopisana do tekstu dla klienta. Zmiana działa od następnego przeliczenia; oferty już zatwierdzone zostają bez zmian.</p>
    {l.map((g, i) => <div key={i} className="gwar-w mt8">
      <label className="fld">Na co<input className="in" value={g.nazwa} maxLength={60} placeholder="np. silniki elektryczne" onChange={e => set(i, { nazwa: e.target.value })} /></label>
      <label className="fld">Ile lat<PoleLiczba calkowita value={g.lata} onChange={v => set(i, { lata: v })} /></label>
      <label className="fld">Kiedy pokazać<select className="in" value={g.kiedy} onChange={e => set(i, { kiedy: e.target.value as Gwarancja['kiedy'] })}>
        <option value="naped">gdy jest napęd</option><option value="montaz">gdy jest montaż</option><option value="zawsze">zawsze</option></select></label>
      <button className="btn xs" onClick={() => setL(l.filter((_, j) => j !== i))} aria-label={`Usuń gwarancję: ${g.nazwa}`}>Usuń</button>
    </div>)}
    {!l.length && <p className="meta mt8">Oferty są teraz bez informacji o gwarancji.</p>}
    <div className="row mt12">
      <Btn k="gwar" cls="pri" disabled={!zm} onClick={() => act('gwar', 'ustawienia', { gwarancje: l }, { ok: 'Zapisane' })}>Zapisz</Btn>
      {l.length < 6 && <button className="btn" onClick={() => setL([...l, { nazwa: '', lata: null, kiedy: 'zawsze' }])}>+ Dodaj gwarancję</button>}
    </div>
  </div>;
}

// ---------- dane firmy na ofercie ----------
function FirmaOferta({ data }: { data: Data }) {
  const { act } = useP();
  const s = data.settings;
  const [f, setF] = useState({ firm_name: s.firm_name, address: s.address, phone: s.phone, vat_pct: s.vat_pct, oferta_wazna_dni: s.oferta_wazna_dni, oferta_stopka: s.oferta_stopka });
  const zm = JSON.stringify(f) !== JSON.stringify({ firm_name: s.firm_name, address: s.address, phone: s.phone, vat_pct: s.vat_pct, oferta_wazna_dni: s.oferta_wazna_dni, oferta_stopka: s.oferta_stopka });
  return <div className="card pad">
    <h3 className="mt0">Dane na ofercie</h3>
    <p className="meta">To widzi klient w nagłówku PDF i w tekście oferty.</p>
    <label className="f">Nazwa firmy</label><input className="in" value={f.firm_name} onChange={e => setF({ ...f, firm_name: e.target.value })} />
    <div className="g2">
      <div><label className="f">Adres</label><input className="in" value={f.address} onChange={e => setF({ ...f, address: e.target.value })} /></div>
      <div><label className="f">Telefon</label><input className="in" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div>
      <div><label className="f">Domyślny VAT (gdy cennik nie ma stawki)</label><select className="in" value={f.vat_pct} onChange={e => setF({ ...f, vat_pct: Number(e.target.value) })}><option value={8}>8% (montaż w mieszkaniu)</option><option value={23}>23%</option></select></div>
      <div><label className="f">Oferta ważna (dni)</label><input className="in" inputMode="numeric" value={f.oferta_wazna_dni} onChange={e => setF({ ...f, oferta_wazna_dni: Number(e.target.value) || 0 })} /></div>
    </div>
    <label className="f">Stopka oferty (warunki, zaliczka, termin)</label>
    <textarea className="in" style={{ minHeight: 70 }} value={f.oferta_stopka} onChange={e => setF({ ...f, oferta_stopka: e.target.value })} placeholder="np. Zaliczka 50% przy zamówieniu. Termin realizacji do 3 tygodni od pomiaru." />
    <div className="row mt8"><Btn k="firma" cls="pri" disabled={!zm} onClick={() => act('firma', 'ustawienia', f, { ok: 'Zapisane' })}>Zapisz</Btn></div>
  </div>;
}
