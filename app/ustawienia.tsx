'use client';
// „Więcej” i to, co pod nim: dane na ofercie, gwarancja, zespół, Telegram, tryb testowy. Każda rzecz ma swój krótki ekran (#ustawienia/<co>).
import { useCallback, useEffect, useState } from 'react';
import { Btn, Spin, PoleLiczba, ROLE_OPIS, ROLE_PL, api, godz, kiedy, temu, useP, type Data, type Gwarancja, type Member } from './ui.tsx';
import { Ikona } from './ikony.tsx';
import { Pozycja } from './dodaj.tsx';
import { Tak } from './cennik.tsx';

const duza = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t;
const lat = (n: number) => `${n} ${n === 1 ? 'rok' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'lata' : 'lat'}`;

/** Ekrany pod „Ustawienia”: tytuł w nagłówku i czy tylko dla właściciela. */
export const USTAWIENIA: Record<string, { t: string; owner?: boolean }> = {
  oferta: { t: 'Dane na ofercie', owner: true }, gwarancja: { t: 'Gwarancja', owner: true }, telegram: { t: 'Telegram' }, bot: { t: 'Tryb testowy i AI', owner: true },
  sprawdzian: { t: 'Sprawdzian bota', owner: true }, demo: { t: 'Firma demo', owner: true },
};

/** „Więcej”: rzeczy używane rzadko, jako lista z opisem. */
export function Wiecej({ data, wyloguj }: { data: Data; wyloguj: () => void }) {
  const { go } = useP();
  const s = data.settings, osob = data.team.length, otwarte = data.tasks.filter(t => !t.done_at).length, czeka = data.proposals.filter(p => p.status === 'czeka').length;
  const polaczony = data.chats.some(c => c.email === data.user.email);
  const grupa = (tytul: string, dzieci: React.ReactNode) => <section className="dz-blok"><h2>{tytul}</h2><div className="grupa">{dzieci}</div></section>;
  return <div className="wiecej">
    <div className="grupa">
      <Pozycja i="czat" t="Wiadomości od bota" o={czeka ? 'Czekają na Twoje „tak”' : 'Nic nie czeka'} ile={czeka} onClick={() => go('propozycje')} />
      <Pozycja i="ok" t="Wszystkie zadania" o={otwarte ? `Do zrobienia: ${otwarte}` : 'Wszystko zrobione'} onClick={() => go('zadania')} />
    </div>
    {grupa('Oferty i ceny', <>
      <Pozycja i="ceny" t="Cenniki" o="Ceny, ile doliczamy, montaż" onClick={() => go('cennik')} />
      {data.owner && <Pozycja i="plik" t="Dane na ofercie" o="Nazwa, adres, telefon, ważność" onClick={() => go('ustawienia', 'oferta')} />}
      {data.owner && <Pozycja i="tarcza" t="Gwarancja" o={s.gwarancje.length ? duza(s.gwarancje.map(g => `${g.nazwa} ${lat(g.lata)}`).join(', ')) : 'Nie ma jej na ofercie'} onClick={() => go('ustawienia', 'gwarancja')} />}
    </>)}
    {grupa('Ludzie i bot', <>
      {data.owner && <Pozycja i="zespol" t="Zespół" o={osob === 1 ? '1 osoba ma dostęp' : `Osoby z dostępem: ${osob}`} onClick={() => go('zespol')} />}
      <Pozycja i="czat" t="Telegram" o={polaczony ? 'Połączony, możesz pisać do bota' : 'Połącz, żeby pisać do bota'} onClick={() => go('ustawienia', 'telegram')} />
      {data.owner && <Pozycja i="ustawienia" t="Tryb testowy i AI" o={`Tryb testowy ${s.test_mode ? 'włączony' : 'wyłączony'}, AI ${s.ai_enabled ? 'włączone' : 'wyłączone'}`} onClick={() => go('ustawienia', 'bot')} />}
    </>)}
    {data.owner && s.narzedzia_test && grupa('Do testów i pokazów', <>
      <Pozycja i="ok" t="Sprawdzian bota" o="Czy bot dobrze rozumie wiadomości" onClick={() => go('ustawienia', 'sprawdzian')} />
      <Pozycja i="okno" t="Firma demo" o="Przykładowe dane do pokazania" onClick={() => go('ustawienia', 'demo')} />
    </>)}
    <button className="btn duzy w100" onClick={wyloguj}>Wyloguj</button>
  </div>;
}

export function Ustawienia({ data, co }: { data: Data; co: string }) {
  switch (co) {
    case 'oferta': return <FirmaOferta key={JSON.stringify(data.settings)} data={data} />;
    case 'gwarancja': return <Gwarancje key={JSON.stringify(data.settings.gwarancje)} zapisane={data.settings.gwarancje} />;
    case 'bot': return <TrybAI data={data} />;
    case 'sprawdzian': return data.settings.narzedzia_test ? <SprawdzianBota /> : null;
    case 'demo': return data.settings.narzedzia_test ? <FirmaDemo /> : null;
    default: return <Telegram data={data} />;
  }
}

/** Wyjście z ekranu z niezapisanym formularzem najpierw pyta. */
function useNiezapisane(zm: boolean) {
  const { niezapisane } = useP();
  useEffect(() => { niezapisane.current = zm; return () => { niezapisane.current = false; }; }, [zm, niezapisane]);
}

// ---------- zespół (tylko właściciel) ----------
function LinkHasla({ who, url }: { who: string; url: string }) {
  const { toast } = useP();
  const [mozna, setMozna] = useState(false);
  useEffect(() => setMozna(typeof navigator.share === 'function'), []);
  const kopiuj = () => navigator.clipboard.writeText(url).then(() => toast('Link skopiowany'), () => toast('Nie udało się skopiować. Zaznacz link i skopiuj go ręcznie.', true));
  return <div className="us-link" role="status"><b>Wyślij ten link: {who}</b>
    <p>Z niego ta osoba ustawi hasło i wejdzie do panelu. Działa raz, przez 7 dni.</p>
    <code>{url}</code>
    <div className="dz-para">{mozna && <button type="button" className="btn duzy pri" onClick={() => navigator.share({ text: `Link do panelu, ustaw w nim swoje hasło: ${url}` }).catch(() => {})}>Wyślij</button>}
      <button type="button" className={'btn duzy' + (mozna ? '' : ' pri')} onClick={kopiuj}>Kopiuj link</button></div></div>;
}
const WyborRoli = ({ v, set }: { v: string; set: (r: string) => void }) => <div className="us-role" role="radiogroup" aria-label="Co ta osoba widzi">{Object.entries(ROLE_PL).map(([k, l]) =>
  <label key={k}><input type="radio" name="rola" checked={v === k} onChange={() => set(k)} /><span><b>{duza(l)}</b><small>{duza(ROLE_OPIS[k])}</small></span></label>)}</div>;

export function Zespol({ data }: { data: Data }) {
  const { act, ask } = useP();
  const [otw, setOtw] = useState<string | null>(null);
  const [f, setF] = useState({ name: '', email: '', role: 'biuro' });
  const [link, setLink] = useState<{ id: string; who: string; url: string } | null>(null);
  const show = (id: string, who: string, token?: string) => { if (token) setLink({ id, who, url: `${location.origin}/haslo?t=${token}` }); };
  const byl = (m: Member) => m.last_login ? `ostatnio ${temu(m.last_login)}` : m.link_valid_to ? 'nie ma jeszcze hasła' : 'jeszcze bez logowania';
  return <div className="us">
    <ul className="card dz-lista">{data.team.map(m => { const ja = m.id === data.user.id, kto = m.name || m.email; return <li key={m.id} className="us-osoba">
      <div className="us-g"><div><b>{kto}{ja && ' (Ty)'}</b><p>{duza(ROLE_PL[m.role] ?? m.role)}, {byl(m)}</p>{m.name && <p>{m.email}</p>}</div>
        {!ja && <button type="button" className="dz-lnk" aria-expanded={otw === m.id} onClick={() => setOtw(otw === m.id ? null : m.id)}>{otw === m.id ? 'Zwiń' : 'Zmień'}</button>}</div>
      {otw === m.id && <div className="of-form">
        <WyborRoli v={m.role} set={role => act('r' + m.id, 'zespol-rola', { id: m.id, role }, { ok: `${kto}: ${ROLE_PL[role]}` })} />
        {!m.z_innej_firmy && <Btn k={'l' + m.id} cls="duzy" onClick={async () => show(m.id, kto, (await act('l' + m.id, 'zespol-link', { id: m.id }))?.token)}>Nowy link do hasła</Btn>}
        <button type="button" className="dz-lnk of-usun" onClick={() => ask({ title: `Odebrać dostęp: ${kto}?`, text: 'Ta osoba nie wejdzie już do panelu.', yes: 'Odbierz dostęp', bad: true, onYes: () => act('d' + m.id, 'zespol-usun', { id: m.id }, { ok: 'Dostęp odebrany' }) })}>Odbierz dostęp</button>
      </div>}
      {link?.id === m.id && <LinkHasla {...link} />}
    </li>; })}</ul>
    {link?.id === 'nowa' && <LinkHasla {...link} />}
    {otw !== 'nowa' ? <button type="button" className="btn duzy ton w100" onClick={() => { setLink(null); setOtw('nowa'); }}><Ikona n="plus" s={20} />Dodaj osobę</button> :
      <form className="card us-pole" onSubmit={e => e.preventDefault()}><h2>Nowa osoba</h2>
        <label className="fld">Imię<input className="in" value={f.name} autoFocus onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="fld">E-mail<input className="in" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
        <div className="fld">Co ta osoba widzi<WyborRoli v={f.role} set={role => setF({ ...f, role })} /></div>
        <div className="dz-para"><Btn k="add" cls="duzy pri" disabled={!f.email.trim()} onClick={async () => { const r = await act('add', 'zespol-dodaj', f, { ok: 'Dodane' }); if (r) { show('nowa', f.name || f.email, r.token); setOtw(null); setF({ name: '', email: '', role: 'biuro' }); } }}>Dodaj</Btn>
          <button type="button" className="btn duzy" onClick={() => setOtw(null)}>Anuluj</button></div>
      </form>}
  </div>;
}

// ---------- Telegram ----------
function Telegram({ data }: { data: Data }) {
  const { act, ask } = useP();
  const [kod, setKod] = useState<{ code: string; wazny_do: string } | null>(null);
  const moj = data.chats.some(c => c.email === data.user.email);
  useEffect(() => { if (moj) setKod(null); }, [data.chats.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="us">
    <section className="card us-pole">
      <h2>{moj ? 'Telegram jest połączony' : 'Połącz swój Telegram'}</h2>
      <p>Nagraj botowi głosówkę, napisz albo wyślij zdjęcie, a on zapisze to w panelu.</p>
      {data.telegram_inna_firma && !kod ? <><p>Twój Telegram pisze teraz do firmy <b>{data.telegram_inna_firma}</b>.</p><Btn k="tgt" cls="duzy pri" onClick={() => act('tgt', 'telegram-tutaj', {}, { ok: 'Telegram pisze teraz do tej firmy' })}>Przenieś tutaj</Btn></>
        : kod ? <div className="us-kod"><p>Wyślij botowi ten kod:</p><strong>{kod.code}</strong><p>Działa do {godz(kod.wazny_do)}.</p></div>
        : <Btn k="kod" cls={'duzy' + (moj ? '' : ' pri')} onClick={async () => setKod(await act('kod', 'telegram-kod', {}))}>{moj ? 'Połącz inny telefon' : 'Pokaż kod'}</Btn>}
    </section>
    {data.chats.length > 0 && <section className="dz-blok"><h2>Połączone osoby</h2><ul className="card dz-lista">{data.chats.map(c => <li key={c.chat_id} className="us-osoba"><div className="us-g">
      <div><b>{c.name || c.email}</b><p>{[c.tg_name, `od ${kiedy(c.created_at)}`].filter(Boolean).join(', ')}</p></div>
      {data.owner && <button type="button" className="dz-lnk of-usun" onClick={() => ask({ title: `Odłączyć Telegram: ${c.name || c.email}?`, text: 'Bot przestanie przyjmować wiadomości z tego telefonu.', yes: 'Odłącz', bad: true, onYes: () => act('x' + c.chat_id, 'telegram-odlacz', { chat_id: c.chat_id }, { ok: 'Odłączone' }) })}>Odłącz</button>}
    </div></li>)}</ul></section>}
  </div>;
}

function TrybAI({ data }: { data: Data }) {
  const { act } = useP();
  const s = data.settings;
  return <div className="us"><section className="card us-tak">
    <Tak label="Tryb testowy" opis="Gdy włączony, nic nie wychodzi samo do klientów." v={s.test_mode} set={v => act('tm', 'ustawienia', { test_mode: v }, { ok: v ? 'Tryb testowy włączony' : 'Tryb testowy wyłączony' })} />
    <Tak label="AI" opis="Dzięki niemu bot rozumie głosówki, wiadomości i zdjęcia." v={s.ai_enabled} set={v => act('ai', 'ustawienia', { ai_enabled: v }, { ok: v ? 'AI włączone' : 'AI wyłączone' })} />
  </section></div>;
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
    <p className="meta">Osobna firma z przykładowym cennikiem, klientami i zleceniami na każdym etapie (pomiary dziś, montaż dziś, produkcja…). Twoje prawdziwe dane zostają nietknięte.</p>
    <Btn k="demo" cls="pri" onClick={async () => { const r = await act('demo', 'demo-utworz', {}, { ok: 'Firma demo gotowa' }); if (r) { setHaslo(r.haslo); odswiez(); } }}>Utwórz firmę demo</Btn>
  </div>;
  if (st.toDemo) return <div className="card pad">
    <h3 className="mt0">To jest firma demo</h3>
    <p className="meta">Po pokazie przywróć dane do stanu początkowego (daty liczą się od dziś).</p>
    <Btn k="dres" cls="pri" onClick={() => ask({ title: 'Wyczyścić demo i wgrać dane od nowa?', yes: 'Resetuj', onYes: async () => { await act('dres', 'demo-reset', {}, { ok: 'Demo zresetowane' }); location.reload(); } })}>Resetuj demo</Btn>
  </div>;
  return <div className="card pad">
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
        {!st.mamTelegram && <span className="meta"> najpierw połącz Telegram w „Więcej”</span>}</>}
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
  useNiezapisane(zm);
  const set = (i: number, p: Partial<GwarWiersz>) => setL(l.map((x, j) => j === i ? { ...x, ...p } : x));
  return <div className="us">
    <p className="us-wstep">Klient widzi gwarancję na ofercie, pod kwotą. Zmiana dotyczy nowych ofert.</p>
    {l.map((g, i) => <section key={i} className="card us-pole">
      <div className="us-dwa"><label className="fld">Na co<input className="in" value={g.nazwa} maxLength={60} placeholder="np. silniki elektryczne" onChange={e => set(i, { nazwa: e.target.value })} /></label>
        <label className="fld">Ile lat<PoleLiczba calkowita value={g.lata} onChange={v => set(i, { lata: v })} /></label></div>
      <label className="fld">Na których ofertach<select className="in" value={g.kiedy} onChange={e => set(i, { kiedy: e.target.value as Gwarancja['kiedy'] })}>
        <option value="naped">Gdy w ofercie jest silnik</option><option value="montaz">Gdy w ofercie jest montaż</option><option value="zawsze">Na każdej</option></select></label>
      <button type="button" className="dz-lnk of-usun" onClick={() => setL(l.filter((_, j) => j !== i))} aria-label={`Usuń gwarancję: ${g.nazwa}`}>Usuń</button>
    </section>)}
    {!l.length && <p className="card dz-pusto">Na ofertach nie ma teraz gwarancji.</p>}
    {l.length < 6 && <button type="button" className="btn duzy" onClick={() => setL([...l, { nazwa: '', lata: null, kiedy: 'zawsze' }])}><Ikona n="plus" s={20} />Dodaj gwarancję</button>}
    <Btn k="gwar" cls="duzy pri" disabled={!zm} onClick={() => act('gwar', 'ustawienia', { gwarancje: l }, { ok: 'Zapisane' })}>{zm ? 'Zapisz' : 'Zapisane'}</Btn>
  </div>;
}

// ---------- dane firmy na ofercie ----------
function FirmaOferta({ data }: { data: Data }) {
  const { act } = useP();
  const { firm_name, address, phone, vat_pct, oferta_wazna_dni, oferta_stopka } = data.settings;
  const zapisane = { firm_name, address, phone, vat_pct, oferta_wazna_dni: oferta_wazna_dni as number | null, oferta_stopka };
  const [f, setF] = useState(zapisane);
  const zm = JSON.stringify(f) !== JSON.stringify(zapisane);
  useNiezapisane(zm);
  return <form className="us" onSubmit={e => e.preventDefault()}>
    <p className="us-wstep">To widzi klient na ofercie.</p>
    <section className="card us-pole">
      <label className="fld">Nazwa firmy<input className="in" value={f.firm_name} onChange={e => setF({ ...f, firm_name: e.target.value })} /></label>
      <label className="fld">Adres<input className="in" value={f.address} onChange={e => setF({ ...f, address: e.target.value })} /></label>
      <label className="fld">Telefon<input className="in" inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
    </section>
    <section className="card us-pole">
      <label className="fld">Ile dni oferta jest ważna<PoleLiczba calkowita value={f.oferta_wazna_dni} onChange={v => setF({ ...f, oferta_wazna_dni: v })} /></label>
      <label className="fld">VAT, gdy cennik go nie podaje<select className="in" value={f.vat_pct} onChange={e => setF({ ...f, vat_pct: Number(e.target.value) })}>{![8, 23].includes(f.vat_pct) && <option value={f.vat_pct}>{f.vat_pct}%</option>}<option value={8}>8%, montaż w mieszkaniu</option><option value={23}>23%</option></select></label>
      <label className="fld">Tekst na dole oferty<textarea className="in" rows={4} value={f.oferta_stopka} onChange={e => setF({ ...f, oferta_stopka: e.target.value })} placeholder="np. Zaliczka 50% przy zamówieniu. Termin do 3 tygodni od pomiaru." /></label>
    </section>
    <Btn k="firma" cls="duzy pri" disabled={!zm || !f.oferta_wazna_dni} onClick={() => act('firma', 'ustawienia', f, { ok: 'Zapisane' })}>{zm ? 'Zapisz' : 'Zapisane'}</Btn>
  </form>;
}
