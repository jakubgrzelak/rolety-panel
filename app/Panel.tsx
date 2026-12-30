'use client';
// Szkielet panelu: nagłówek, menu, odświeżanie na żywo, loadery na przyciskach, podświetlenie zmian, dymki zamiast confirm().
// Wzorce wyciągnięte z CRM wizyt. Zakładki domenowe (zlecenia, kalendarz montaży, klienci) dopisz obok „Dziś”.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Btn, P, TZ, api, dzis, godz, kiedy, temu, useP, useSzeroki, ustawFirme, type Act, type Ask, type Data, type Proposal, type Tab, type Task } from './ui.tsx';
import { CennikTab } from './cennik.tsx';
import { Klienci } from './klienci.tsx';
import { USTAWIENIA, Ustawienia, Wiecej, Zespol } from './ustawienia.tsx';
import { Oferty } from './oferta.tsx';
import { Zlecenia } from './zlecenia.tsx';
import { Dzis, Powitanie } from './dzis.tsx';
import { Ikona, type NazwaIkony } from './ikony.tsx';
import { Dodaj, Powiadomienia } from './dodaj.tsx';
import { imie } from '../lib/dzis.ts';
import { Znak } from './logo.tsx';
import { Galeria } from './galeria.tsx';
import { DZIAL, Powiazanie, ZadanieForm } from './zadania.tsx';

/** Dymek z pytaniem zamiast window.confirm(). „word” = trzeba wpisać słowo (np. USUŃ) przy nieodwracalnych. */
function AskBox({ a, close }: { a: Ask; close: () => void }) {
  const [w, setW] = useState('');
  return <>
    <div className="chg-back" onClick={close} />
    <div className={'chg bottom pyt' + (a.bad ? ' zle' : '')} role="dialog" aria-modal="true" aria-label={a.title}>
      <div className="chg-head"><span className="chg-ic">{a.bad ? '!' : '?'}</span><span>{a.title}</span></div>
      {a.text && <p className="meta mt8 pre">{a.text}</p>}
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
    <header className="top"><Znak size={36} /><span className="sk" style={{ width: 180, height: 22 }} /></header>
    <main className="main"><div className="card pad"><span className="sk" style={{ height: 120 }} /></div></main>
  </div>;
}

const TYTUL: Record<Tab, string> = { dzis: 'Dziś', zlecenia: 'Zlecenia', oferty: 'Oferta', klienci: 'Klienci', zadania: 'Zadania', cennik: 'Cenniki', propozycje: 'Wiadomości od bota', zespol: 'Zespół', ustawienia: 'Ustawienia', wiecej: 'Więcej' };
const POD_WIECEJ: Tab[] = ['cennik', 'propozycje', 'zespol', 'ustawienia'];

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

  const szeroki = useSzeroki();
  const [dodaj, setDodaj] = useState(false);
  const zamknijDodaj = useCallback(() => setDodaj(false), []);
  const niezapisane = useRef(false);
  const tu = useRef('#dzis');       // aktualne miejsce; „skad” w historii = miejsce, z którego przyszliśmy

  /** Przejście w panelu. Każde miejsce trafia do historii, więc „wstecz” w telefonie wraca do poprzedniego; powrót tam, skąd przyszliśmy, cofa historię. */
  const go = useCallback((t: Tab, id?: string) => {
    const cel = `#${t}${id ? '/' + id : ''}`;
    const idz = () => {
      if (cel === tu.current) return;
      const skad = tu.current;
      tu.current = cel; setTab(t); setSel(id ?? null);
      if (history.state?.skad === cel) history.back();
      else { history.pushState({ skad }, '', cel); scrollTo(0, 0); }
    };
    if (niezapisane.current && cel !== tu.current) setAsk({ title: 'Masz niezapisane zmiany', text: 'Jeśli wyjdziesz teraz, zmiany przepadną.', yes: 'Wyjdź bez zapisu', no: 'Zostań', bad: true, onYes: () => { niezapisane.current = false; idz(); } });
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
      tu.current = cel; setDodaj(false); setAsk(null);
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
  const live = fresh.fails < 2;
  const ogr = data.user.role === 'zaklad' || data.user.role === 'monter';
  const wolno: Tab[] = ogr ? ['dzis', 'zlecenia'] : ['dzis', 'zlecenia', 'oferty', 'zadania', 'klienci', 'cennik', 'propozycje', 'ustawienia', 'wiecej', ...(data.owner ? ['zespol' as const] : [])];
  // oferta nie ma już swojej zakładki: otwiera się jako strona w obrębie zleceń (#oferty/<id>)
  const wyloguj = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/login'; };
  const przelacz = (org_id: string) => {
    const idz = async () => { niezapisane.current = false; try { await api('firma-przelacz', { org_id }); location.replace('/'); } catch (e) { setToast({ t: (e as Error).message, bad: true }); } };
    if (niezapisane.current) setAsk({ title: 'Masz niezapisane zmiany', text: 'Jeśli przełączysz firmę teraz, zmiany przepadną.', yes: 'Przełącz bez zapisu', no: 'Zostań', bad: true, onYes: idz });
    else idz();
  };
  // „Ustawienia” to kilka krótkich ekranów; nieznany albo niedozwolony adres pokazuje „Więcej”
  const ust = tab === 'ustawienia' && sel && USTAWIENIA[sel] && (data.owner || !USTAWIENIA[sel].owner) ? sel : null;
  const widoczna: Tab = !wolno.includes(tab) ? 'dzis' : tab === 'ustawienia' && !ust ? 'wiecej' : tab;
  /** Pozycja menu, w której jesteśmy. Zadania na telefonie są pod „Więcej”, na komputerze mają swoje miejsce. */
  const wMenu = (k: Tab, tel: boolean) => k === widoczna || (k === 'zlecenia' && widoczna === 'oferty') || (k === 'wiecej' && (POD_WIECEJ.includes(widoczna) || (tel && widoczna === 'zadania')));
  const MENU: [Tab, NazwaIkony][] = ogr ? [['dzis', 'dzis'], ['zlecenia', 'okno']] : [['dzis', 'dzis'], ['zlecenia', 'okno'], ['zadania', 'ok'], ['klienci', 'osoba'], ['wiecej', 'menu']];
  const nazwaMenu = (k: Tab) => k === 'zlecenia' && data.user.role === 'monter' ? 'Montaże' : TYTUL[k];
  const przyciskMenu = ([k, i]: [Tab, NazwaIkony]) => <button key={k} aria-current={wMenu(k, true) ? 'page' : undefined} onClick={() => go(k)}><Ikona n={i} s={24} />{nazwaMenu(k)}</button>;
  const telMenu = MENU.filter(([k]) => k !== 'zadania');
  const nazwaFirmy = data.firmy.length > 1
    ? <select className="firma" aria-label="Firma" value={data.user.org_id} onChange={e => przelacz(e.target.value)}>{data.firmy.map(f => <option key={f.org_id} value={f.org_id}>{f.name}</option>)}</select>
    : <span>{data.settings.firm_name || data.user.org}</span>;
  const karta = widoczna === 'zlecenia' && !!sel;
  const oferta = widoczna === 'oferty' ? data.oferty.find(o => o.id === sel) : undefined;
  const klient = widoczna === 'klienci' && !!sel, produkt = widoczna === 'cennik' && !!sel;
  const tytul = oferta?.klient.imie_nazwisko || (ust ? USTAWIENIA[ust].t : nazwaMenu(widoczna));
  const podstrona = POD_WIECEJ.includes(widoczna) || widoczna === 'zadania';

  return (
    <P.Provider value={{ busy, act, ask: setAsk, toast: (t, bad) => setToast({ t, bad }), go, sel, niezapisane }}>
      <header className="top">
        {widoczna === 'oferty' ? <button className="ikb tylko-tel" aria-label="Wróć" onClick={() => oferta?.order_id ? go('zlecenia', oferta.order_id) : go('dzis')}><Ikona n="wroc" /></button> : karta ? <button className="ikb tylko-tel" aria-label="Wróć do listy zleceń" onClick={() => go('zlecenia')}><Ikona n="wroc" /></button> : klient || produkt ? <button className="ikb tylko-tel" aria-label="Wróć do listy" onClick={() => go(widoczna)}><Ikona n="wroc" /></button> : podstrona ? <button className="ikb tylko-tel" aria-label="Wróć do Więcej" onClick={() => go('wiecej')}><Ikona n="wroc" /></button> : <span className="tylko-tel"><Znak size={36} /></span>}
        <div className="tytul tylko-tel">{widoczna === 'dzis' ? <Powitanie d={data} test /> : <h1>{tytul}</h1>}{data.firmy.length > 1 && widoczna === 'dzis' && nazwaFirmy}</div>
        <div className="nazwa tylko-komp"><Znak size={36} />{nazwaFirmy}</div>
        <nav className="menu" aria-label="Menu">{MENU.map(([k]) => <button key={k} aria-current={wMenu(k, false) ? 'page' : undefined} onClick={() => go(k)}>{nazwaMenu(k)}</button>)}</nav>
        <div className="prawo">
          {!live && <span className="tag zle" role="status">Brak połączenia</span>}
          {data.settings.test_mode && <span className="tag tylko-komp">Tryb testowy</span>}
          {!ogr && <Powiadomienia d={data} />}
          {!ogr && <button className="btn duzy pri tylko-komp" onClick={() => setDodaj(true)}><Ikona n="plus" s={20} />Dodaj</button>}
          <span className="tylko-komp osoba">{imie(data.user.name) || data.user.email}</span>
          {ogr && <button className="ikb" aria-label="Wyloguj" title="Wyloguj" onClick={wyloguj}><Ikona n="wyjdz" /></button>}
        </div>
      </header>
      {widoczna === 'oferty' && <Oferty d={data} />}
      {widoczna === 'zlecenia' && <Zlecenia d={data} flash={flash} />}
      {widoczna === 'klienci' && <Klienci d={data} />}
      {widoczna === 'zadania' && <ZadaniaTab data={data} flash={flash} />}
      {!['oferty', 'zlecenia', 'klienci', 'zadania'].includes(widoczna) && <main className={'main' + (podstrona ? ' pod' : '')}>
        {podstrona && <div className="pod-g tylko-komp"><button type="button" className="dz-lnk" onClick={() => go(produkt && !szeroki ? 'cennik' : 'wiecej')}><Ikona n="wroc" s={20} />{produkt && !szeroki ? 'Wszystkie cenniki' : 'Więcej'}</button><h1>{tytul}</h1></div>}
        {widoczna === 'cennik' && <CennikTab d={data} />}
        {widoczna === 'dzis' && <Dzis d={data} zadania={lista => <Zadania data={data} lista={lista} flash={flash} />} wierszZadania={t => <WierszZadania key={t.id} t={t} data={data} flash={flash} />} />}
        {widoczna === 'wiecej' && <Wiecej data={data} wyloguj={wyloguj} />}
        {widoczna === 'propozycje' && <Propozycje data={data} flash={flash} />}
        {widoczna === 'zespol' && data.owner && <Zespol data={data} />}
        {ust && <Ustawienia key={ust} data={data} co={ust} />}
      </main>}
      {/* na ofercie na dole jest jej własny przycisk; menu wraca po wyjściu strzałką */}
      {!oferta && <nav className="dol" aria-label="Menu">
        {telMenu.slice(0, 2).map(przyciskMenu)}
        {!ogr && <button className="plus" onClick={() => setDodaj(true)}><i><Ikona n="plus" /></i>Dodaj</button>}
        {telMenu.slice(2).map(przyciskMenu)}
      </nav>}
      {dodaj && <Dodaj d={data} zamknij={zamknijDodaj} />}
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

/** Zadania na dziś i zaległe. Filtr osób jest w zakładce Zadania. */
function Zadania({ data, lista, flash }: { data: Data; lista: Task[]; flash: Set<string> }) {
  const { go } = useP();
  const [wiecej, setWiecej] = useState(false);
  const ogr = data.user.role === 'zaklad' || data.user.role === 'monter', LIMIT = 6;
  // najpierw swoje i niczyje, potem cudze; w środku zostaje kolejność z serwera (pilne wyżej)
  const cudze = (t: Task) => !!t.assignee_role || (!!t.assignee_id && t.assignee_id !== data.user.id) ? 1 : 0;
  const naDzis = [...lista].filter(t => ogr || t.day <= dzis()).sort((a, b) => +!!a.done_at - +!!b.done_at || +!!b.pilne - +!!a.pilne || (ogr ? 0 : cudze(a) - cudze(b)));
  const ile = naDzis.filter(t => !t.done_at).length;
  if (ogr && !naDzis.length) return null;
  return <section className="dz-blok"><h2>{ogr ? 'Zadania dla Ciebie' : 'Zadania'}{ile > 0 && <span>{ile}</span>}</h2>
    <div className="card dz-zad">
      {naDzis.length > 0 && <ul className="zl-list">{(wiecej ? naDzis : naDzis.slice(0, LIMIT)).map(t => <WierszZadania key={t.id} t={t} data={data} flash={flash} />)}</ul>}
      {naDzis.length > LIMIT && <button className="dz-lnk" aria-expanded={wiecej} onClick={() => setWiecej(!wiecej)}>{wiecej ? 'Pokaż mniej' : `Pokaż jeszcze ${naDzis.length - LIMIT}`}</button>}
      {!ogr && <ZadanieForm d={data} szybki />}
      {!ogr && <button className="dz-lnk" onClick={() => go('zadania')}>Wszystkie zadania</button>}
    </div>
  </section>;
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
const ZRODLO: Record<string, string> = { glos: 'głosówka', tekst: 'wiadomość', zdjecie: 'zdjęcie', panel: 'panel' };
const STATUS: Record<string, [string, string]> = { czeka: ['czeka', 's-oczekuje'], zatwierdzona: ['zatwierdzona', 's-potwierdzona'], odrzucona: ['odrzucona', 's-odwolana'], blad: ['błąd', 's-brak_odpowiedzi'] };

function Propozycje({ data, flash }: { data: Data; flash: Set<string> }) {
  const { act } = useP();
  const [all, setAll] = useState(false);
  const list = data.proposals.filter(p => all || p.status === 'czeka');
  return <>
    {!list.length ? <p className="card dz-pusto"><b>Nic nie czeka.</b> Gdy bot nie będzie pewny, co zapisać, zapyta o to tutaj.</p> :
      <div className="cards prop-l">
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
                {(d.dla || d.pilne) && <div>{d.pilne && <span className="pill s-pilne">pilne</span>} {d.dla && <>Dla: <b>{d.dla}</b></>}</div>}
                {d.termin_iso && <div>Termin: {kiedy(d.termin_iso)}{d.termin_dokladny ? '' : ' (orientacyjnie)'}</div>}
                {(d.klient?.imie_nazwisko || d.klient?.adres || d.klient?.telefon) && <div>Klient: {[d.klient.imie_nazwisko, d.klient.telefon, d.klient.adres].filter(Boolean).join(', ')}</div>}
                {d.kwota_zl != null && <div>Kwota: {new Intl.NumberFormat('pl-PL').format(d.kwota_zl)} zł</div>}
                {d.zadania?.filter((z: any) => z?.tytul).length > 1 && <ol className="mt6">{d.zadania.filter((z: any) => z?.tytul).map((z: any, i: number) => <li key={i}>{z.pilne && <span className="pill s-pilne">pilne</span>} {z.tytul}{z.dla ? `, dla: ${z.dla}` : ''}{z.termin_iso ? `, ${kiedy(z.termin_iso)}` : ''}{z.opis ? <span className="meta"> – {z.opis}</span> : null}</li>)}</ol>}
                {d.pozycje?.length > 0 && <ul className="mt6">{d.pozycje.map((x: any, i: number) => <li key={i}>{x.ilosc ? x.ilosc + '× ' : ''}{x.nazwa}{x.wymiary ? ` (${x.wymiary})` : ''}{x.uwagi ? ` – ${x.uwagi}` : ''}</li>)}</ul>}
                {d.kogo && <div>Kto: {d.kogo}</div>}
                {d.wybrane_zadania?.map((z: any) => <div key={z.id}>• {z.tytul}</div>)}
                {d.zmiany?.map((z: any) => <div key={z.co}>{z.co}: było {z.przed || 'puste'}, będzie <b>{z.po}</b></div>)}
                {d.opis && <p className="pre mt6">{d.opis}</p>}
              </div>
              {p.photo_ids.length > 0 && <Galeria className="thumbs mt8" alt="zdjęcie z Telegrama" urls={p.photo_ids.map(id => data.zdjecia[id])} />}
              {p.input_text && <details className="mt8"><summary className="meta">Oryginalna wiadomość</summary><p className="bubble pre">{p.input_text}</p></details>}
              {p.status === 'czeka' && p.action === 'dokumentacja' ? <WyborZlecenia p={p} data={data} /> : p.status === 'czeka' ? <div className="dz-para">
                <Btn k={'ok' + p.id} cls="duzy pri" onClick={() => act('ok' + p.id, 'propozycja', { id: p.id, zatwierdz: true }, { ok: 'Zatwierdzone' })}>Tak, zapisz</Btn>
                <Btn k={'no' + p.id} cls="duzy" onClick={() => act('no' + p.id, 'propozycja', { id: p.id, zatwierdz: false }, { ok: 'Odrzucone' })}>Odrzuć</Btn>
              </div> : <p className="meta mt8">{p.decided_by} · {p.decided_at && temu(p.decided_at)}{p.error && <span className="bad"> · {p.error}</span>}</p>}
            </article>
          );
        })}
      </div>}
    <button type="button" className="dz-lnk" aria-pressed={all} onClick={() => setAll(!all)}>{all ? 'Pokaż tylko to, co czeka' : 'Pokaż ostatnie 14 dni'}</button>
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
