'use client';
// Zadania powiązane ze zleceniem / ofertą: etykieta z linkiem przy zadaniu i sekcja „Zadania” w karcie.
import { useCallback, useEffect, useState } from 'react';
import { Btn, api, dzis, godz, useP, type Task } from './ui.tsx';

const dzienKrotko = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: '2-digit' });

/** Klikalna etykieta „Zlecenie nr 3 · Kowalski” / „Oferta 4 · Nowak” przy zadaniu. */
export function Powiazanie({ t, bezOfert }: { t: Task; bezOfert?: boolean }) {
  const { go } = useP();
  if (t.order_id && t.zl_nr != null) return <button className="link-chip" onClick={() => go('zlecenia', t.order_id!)} title="Otwórz zlecenie">🔗 Zlecenie nr {t.zl_nr}{t.zl_klient ? ` · ${t.zl_klient}` : ''}</button>;
  if (t.offer_id && bezOfert) return <span className="link-chip">Oferta {t.of_nr ?? ''}{t.of_klient ? ` · ${t.of_klient}` : ''}</span>;
  if (t.offer_id) return <button className="link-chip" onClick={() => go('oferty', t.offer_id!)} title="Otwórz ofertę">🔗 Oferta {t.of_nr ?? '(szkic)'}{t.of_klient ? ` · ${t.of_klient}` : ''}</button>;
  return null;
}

/** Sekcja „Zadania” w karcie zlecenia albo oferty: lista z odhaczaniem + szybkie dodanie (z terminem), od razu podpięte. */
export function ZadaniaKarty({ orderId, offerId, odswiez }: { orderId?: string | null; offerId?: string | null; odswiez?: unknown }) {
  const { act } = useP();
  const [lista, setLista] = useState<Task[] | null>(null);
  const [f, setF] = useState({ title: '', day: dzis() });
  const klucz = orderId ? { order_id: orderId } : { offer_id: offerId };
  const wczytaj = useCallback(() => api('zadania-dla', klucz).then(setLista).catch(() => setLista([])), [orderId, offerId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { wczytaj(); }, [wczytaj, odswiez]);
  const k = 'zk' + (orderId ?? offerId);
  const dodaj = async () => {
    if (!f.title.trim()) return;
    if (await act(k, 'zadanie', { title: f.title, day: f.day, order_id: orderId ?? undefined, offer_id: offerId ?? undefined }, { ok: 'Zadanie dodane' })) { setF({ title: '', day: dzis() }); wczytaj(); }
  };
  return <div className="sec"><h3>Zadania{lista && lista.filter(t => !t.done_at).length > 0 && <span className="ccount">{lista.filter(t => !t.done_at).length}</span>}</h3>
    {!lista ? <span className="sk" style={{ height: 40 }} /> : lista.length > 0 && <ul className="zk-list">{lista.map(t =>
      <li key={t.id} className={t.done_at ? 'done' : ''}>
        <input type="checkbox" checked={!!t.done_at} aria-label="zrobione" onChange={async e => { await act('t' + t.id, 'zadanie-odhacz', { id: t.id, done: e.target.checked }); wczytaj(); }} />
        <div className="grow"><span className={'meta' + (t.day < dzis() && !t.done_at ? ' late' : '')}>{t.day === dzis() ? 'dziś' : dzienKrotko(t.day)}{t.starts_at ? ` ${godz(t.starts_at)}` : ''} · </span>{t.title}
          {t.source === 'regula' && <span className="ai">AUTO</span>}{t.source === 'telegram' && <span className="ai">TELEGRAM</span>}
          {t.note && <small className="pre">{t.note}</small>}</div>
      </li>)}</ul>}
    <form className="zk-add" onSubmit={e => { e.preventDefault(); dodaj(); }}>
      <input className="in sm" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Nowe zadanie, np. zadzwonić w sprawie koloru" aria-label="Nowe zadanie" />
      <input className="in sm auto" type="date" value={f.day} onChange={e => setF({ ...f, day: e.target.value })} aria-label="Dzień" />
      <Btn k={k} cls="pri sm" disabled={!f.title.trim()} onClick={dodaj}>Dodaj</Btn>
    </form>
  </div>;
}
