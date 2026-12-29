'use client';
// Zadania powiązane ze zleceniem / ofertą: etykieta z linkiem przy zadaniu i sekcja „Zadania” w karcie.
import { useCallback, useEffect, useState } from 'react';
import { Btn, api, dzis, godz, useP, type Data, type Task } from './ui.tsx';

const dzienKrotko = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(',', '');

/** Klikalna etykieta „Zlecenie nr 3 · Kowalski” / „Oferta 4 · Nowak” przy zadaniu. */
export function Powiazanie({ t, bezOfert }: { t: Task; bezOfert?: boolean }) {
  const { go } = useP();
  if (t.order_id && t.zl_nr != null) return <button className="link-chip" onClick={() => go('zlecenia', t.order_id!)} title="Otwórz zlecenie">🔗 Zlecenie nr {t.zl_nr}{t.zl_klient ? ` · ${t.zl_klient}` : ''}</button>;
  if (t.offer_id && bezOfert) return <span className="link-chip">Oferta {t.of_nr ?? ''}{t.of_klient ? ` · ${t.of_klient}` : ''}</span>;
  if (t.offer_id) return <button className="link-chip" onClick={() => go('oferty', t.offer_id!)} title="Otwórz ofertę">🔗 Oferta {t.of_nr ?? '(szkic)'}{t.of_klient ? ` · ${t.of_klient}` : ''}</button>;
  return null;
}

/** Sekcja „Zadania” w karcie zlecenia albo oferty: lista z odhaczaniem + szybkie dodanie (z terminem), od razu podpięte. */
export function ZadaniaKarty({ d, orderId, offerId, odswiez, onIle }: { d: Data; orderId?: string | null; offerId?: string | null; odswiez?: unknown; onIle?: (otwarte: number) => void }) {
  const { act } = useP();
  const [lista, setLista] = useState<Task[] | null>(null);
  const [f, setF] = useState({ title: '', day: dzis(), kto: '', pilne: false });
  const klucz = orderId ? { order_id: orderId } : { offer_id: offerId };
  const wczytaj = useCallback(() => api('zadania-dla', klucz).then(setLista).catch(() => setLista([])), [orderId, offerId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { wczytaj(); }, [wczytaj, odswiez]);
  useEffect(() => { if (lista) onIle?.(lista.filter(t => !t.done_at).length); }, [lista, onIle]);
  const k = 'zk' + (orderId ?? offerId);
  const dzialy = (['zaklad', 'monter', 'biuro'] as const).filter(r => d.ludzie.some(l => l.role === r));
  const dlaKogo = (t: Task) => t.assignee_role ? DZIAL[t.assignee_role] ?? t.assignee_role : t.assignee_id === d.user.id ? 'mnie' : t.assignee_name;
  const dodaj = async () => {
    if (!f.title.trim()) return;
    const rola = f.kto.startsWith('rola:') ? f.kto.slice(5) : null;
    if (await act(k, 'zadanie', { title: f.title, day: f.day, pilne: f.pilne, assignee_id: rola ? null : f.kto || null, assignee_role: rola, order_id: orderId ?? undefined, offer_id: offerId ?? undefined }, { ok: 'Zadanie dodane' })) {
      setF({ ...f, title: '', pilne: false }); wczytaj();
    }
  };
  return <div className="sec"><h3>Zadania{lista && lista.filter(t => !t.done_at).length > 0 && <span className="ccount">{lista.filter(t => !t.done_at).length}</span>}</h3>
    {!lista ? <span className="sk" style={{ height: 40 }} /> : lista.length > 0 && <ul className="zl-list">{lista.map(t => {
      const pilne = t.pilne && !t.done_at, zalegle = t.day < dzis() && !t.done_at;
      const meta = [pilne && <b className="zl-pilne">pilne</b>, zalegle ? <b className="zl-late">zaległe od {dzienKrotko(t.day)}</b> : <>{t.day === dzis() ? 'dziś' : dzienKrotko(t.day)}{t.starts_at ? ` ${godz(t.starts_at)}` : ''}</>,
        (t.assignee_id || t.assignee_role) && <>{dlaKogo(t)}</>, t.done_at && t.done_name && <>zrobił(a): {t.done_name}</>, t.source === 'telegram' && <>z Telegrama</>, t.source === 'regula' && <>automatyczne</>].filter(Boolean);
      return <li key={t.id} className={'zl-row' + (t.done_at ? ' done' : '') + (pilne ? ' pilne' : '')}>
        <input type="checkbox" className="zl-cb" checked={!!t.done_at} aria-label="zrobione" onChange={async e => { await act('t' + t.id, 'zadanie-odhacz', { id: t.id, done: e.target.checked }); wczytaj(); }} />
        <div className="zl-body" style={{ cursor: 'default' }}>
          <div className="zl-t">{pilne && <span className="zl-dot" aria-hidden />}{t.title}</div>
          <div className="zl-m">{meta.map((m, i) => <span key={i}>{i > 0 && <span className="zl-sep"> · </span>}{m}</span>)}</div>
          {t.note && <div className="zl-m pre">{t.note}</div>}
        </div>
      </li>;
    })}</ul>}
    <form className="zk-add" onSubmit={e => { e.preventDefault(); dodaj(); }}>
      <input className="in sm" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Nowe zadanie, np. zadzwonić w sprawie koloru" aria-label="Nowe zadanie" />
      <select className="in sm auto" value={f.kto} onChange={e => setF({ ...f, kto: e.target.value })} aria-label="dla kogo">
        <option value="">dla: nikt konkretny</option>
        {dzialy.map(r => <option key={r} value={'rola:' + r}>dla: {DZIAL[r]}</option>)}
        {d.ludzie.map(l => <option key={l.id} value={l.id}>dla: {l.id === d.user.id ? 'mnie' : l.name}</option>)}
      </select>
      <input className="in sm auto" type="date" value={f.day} onChange={e => setF({ ...f, day: e.target.value })} aria-label="Dzień" />
      <label className="chk"><input type="checkbox" checked={f.pilne} onChange={e => setF({ ...f, pilne: e.target.checked })} /> pilne</label>
      <Btn k={k} cls="pri sm" disabled={!f.title.trim()} onClick={dodaj}>Dodaj</Btn>
    </form>
  </div>;
}

// ---------- „dotyczy”: wybór zlecenia albo oferty z podpowiedziami ----------
export interface Dot { order_id: string | null; offer_id: string | null; label: string }
export const DOT_PUSTE: Dot = { order_id: null, offer_id: null, label: '' };
const bezPl = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
/** Etykieta powiązania zadania (do edycji). */
export const dotZadania = (t: Task): Dot => t.order_id && t.zl_nr != null ? { order_id: t.order_id, offer_id: null, label: `Zlecenie nr ${t.zl_nr}${t.zl_klient ? ' · ' + t.zl_klient : ''}` }
  : t.offer_id ? { order_id: null, offer_id: t.offer_id, label: `Oferta ${t.of_nr ?? '(szkic)'}${t.of_klient ? ' · ' + t.of_klient : ''}` } : DOT_PUSTE;

export function Dotyczy({ d, value, onChange }: { d: Data; value: Dot; onChange: (v: Dot) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  if (value.label) return <span className="dot-wybrane">🔗 {value.label}<button type="button" aria-label="usuń powiązanie" onClick={() => onChange(DOT_PUSTE)}>×</button></span>;
  const opcje: (Dot & { szuk: string; extra?: string })[] = [
    ...d.zlecenia.filter(z => z.stage !== 'anulowane').map(z => ({ order_id: z.id, offer_id: null, label: `Zlecenie nr ${z.nr}${z.client_name ? ' · ' + z.client_name : ''}`, szuk: `${z.nr} ${z.client_name ?? ''} ${z.title} ${z.address}`, extra: [z.title, z.address].filter(Boolean).join(', ') })),
    // oferta bez zlecenia (szkic albo jeszcze niepodpięta)
    ...d.oferty.filter(o => !o.order_id && o.status !== 'anulowana').map(o => ({ order_id: null, offer_id: o.id, label: `Oferta ${o.nr ?? '(szkic)'}${o.klient?.imie_nazwisko ? ' · ' + o.klient.imie_nazwisko : ''}`, szuk: `${o.nr ?? ''} ${o.klient?.imie_nazwisko ?? ''} ${o.klient?.adres ?? ''}` })),
  ];
  const slowa = bezPl(q).split(/\s+/).filter(Boolean);
  const pasuja = opcje.filter(o => slowa.every(w => bezPl(o.label + ' ' + o.szuk).includes(w))).slice(0, 8);
  return <span className="dot-pole">
    <input className="in sm" value={q} placeholder="dotyczy: nazwisko albo nr" aria-label="dotyczy zlecenia lub oferty"
      onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
    {open && pasuja.length > 0 && <ul className="dot-lista" role="listbox">{pasuja.map(o =>
      <li key={o.order_id ?? o.offer_id}><button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { onChange({ order_id: o.order_id, offer_id: o.offer_id, label: o.label }); setQ(''); setOpen(false); }}>{o.label}{o.extra && <small className="meta"> {o.extra}</small>}</button></li>)}</ul>}
  </span>;
}

// ---------- formularz zadania: nowe albo edycja (osoba / dział, dzień, pilne, dotyczy) ----------
export const DZIAL: Record<string, string> = { zaklad: 'cały zakład', monter: 'wszyscy monterzy', biuro: 'całe biuro', wlasciciel: 'szef' };
/** szybki: jedno pole „Dodaj zadanie…”; osoba, dzień, „dotyczy” i pilne pokazują się dopiero po wpisaniu. */
export function ZadanieForm({ d, t, onDone, szybki }: { d: Data; t?: Task; onDone?: () => void; szybki?: boolean }) {
  const { act } = useP();
  const start = () => ({ title: t?.title ?? '', note: t?.note ?? '', day: t?.day ?? dzis(), kto: t?.assignee_role ? 'rola:' + t.assignee_role : t?.assignee_id ?? '', pilne: !!t?.pilne, dot: t ? dotZadania(t) : DOT_PUSTE });
  const [f, setF] = useState(start);
  const dzialy = (['zaklad', 'monter', 'biuro'] as const).filter(r => d.ludzie.some(l => l.role === r));
  const k = t ? 'e' + t.id : 'dodaj';
  const zapisz = async () => {
    if (!f.title.trim()) return;
    const rola = f.kto.startsWith('rola:') ? f.kto.slice(5) : null;
    const ok = await act(k, 'zadanie', {
      ...(t ? { id: t.id, starts_at: t.starts_at, duration_min: t.duration_min } : {}), title: f.title, note: f.note, day: f.day, pilne: f.pilne,
      assignee_id: rola ? null : f.kto || null, assignee_role: rola, order_id: f.dot.order_id ?? '', offer_id: f.dot.offer_id ?? '',
    }, { ok: t ? 'Zapisane' : 'Dodane' });
    if (ok) { if (!t) setF({ ...start(), day: f.day, kto: f.kto }); onDone?.(); }
  };
  const zwin = szybki && !t && !f.title.trim();
  if (zwin) return <form className="zl-add" onSubmit={e => e.preventDefault()}>
    <span className="zl-plus" aria-hidden>＋</span>
    <input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Dodaj zadanie…" aria-label="co zrobić" />
  </form>;
  return <form className={'zad-add' + (t ? ' edycja' : '') + (szybki && !t ? ' zl-add-open' : '')} onSubmit={e => { e.preventDefault(); zapisz(); }}>
    <input className="in grow" autoFocus={!t} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Nowe zadanie, np. zamówić prowadnice" aria-label="co zrobić" />
    <select className="in sm auto" value={f.kto} onChange={e => setF({ ...f, kto: e.target.value })} aria-label="dla kogo">
      <option value="">dla: nikt konkretny</option>
      {dzialy.map(r => <option key={r} value={'rola:' + r}>dla: {DZIAL[r]}</option>)}
      {d.ludzie.map(l => <option key={l.id} value={l.id}>dla: {l.id === d.user.id ? 'mnie' : l.name}</option>)}
    </select>
    <input className="in sm auto" type="date" value={f.day} onChange={e => setF({ ...f, day: e.target.value || dzis() })} aria-label="dzień" />
    <Dotyczy d={d} value={f.dot} onChange={dot => setF({ ...f, dot })} />
    <label className="chk"><input type="checkbox" checked={f.pilne} onChange={e => setF({ ...f, pilne: e.target.checked })} /> pilne</label>
    {t && <textarea className="in grow" rows={2} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="Szczegóły" aria-label="szczegóły" />}
    <Btn k={k} cls="pri" disabled={!f.title.trim()} onClick={zapisz}>{t ? 'Zapisz' : 'Dodaj'}</Btn>
    {(t || szybki || onDone) && <button type="button" className="btn" onClick={() => onDone ? onDone() : setF(start())}>Anuluj</button>}
  </form>;
}
