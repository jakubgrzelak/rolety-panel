'use client';
// Zakładki firmy roletowej: Oferty (szkice z Telegrama i z panelu), Zlecenia (etapy), Klienci (historia po telefonie / nazwisku), Cennik.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { TerminEdit } from './dzis.tsx';
import { Galeria } from './galeria.tsx';
import { Dokumentacja, type Wpis } from './dokumentacja.tsx';
import { ZadaniaKarty } from './zadania.tsx';
import { WyslijOferte } from './wyslij.tsx';
import { Btn, PoleLiczba, useZmienEtap, ETAPY, ETAP_PL, STATUS_OFERTY, api, data as dataPl, kiedy, nrOferty, temu, useP, zl, type Cennik, type Data, type Klient, type Oferta, type Pozycja, type Wyliczenie } from './ui.tsx';
import { inneDodatki, montazWCenie, opisGwarancji, opisM2, opisM2Pozycji, opisRabatu, stawkiVat, Z_SUM_SZEF } from '../lib/wycena.ts';

// ======================= OFERTY =======================
/** Oferta jako strona w obrębie zlecenia (#oferty/<id>). Osobnej listy ofert nie ma: wszystko żyje w zleceniu, szkice widać w „Dziś”. */
export function Oferty({ d }: { d: Data; flash: Set<string> }) {
  const { go, sel } = useP();
  useEffect(() => { if (!sel) go('zlecenia'); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const o = d.oferty.find(x => x.id === sel) ?? null;
  const z = o?.order_id ? d.zlecenia.find(x => x.id === o.order_id) : null;
  const wroc = () => o?.order_id ? go('zlecenia', o.order_id) : go('dzis');
  return <main className="main of-strona">
    <button className="lnk wstecz" onClick={wroc}>← {z ? `Zlecenie nr ${z.nr}${z.client_name ? ', ' + z.client_name : ''}` : o?.order_id ? 'Zlecenie' : 'Dziś'}</button>
    {!d.cennik.products.length && <div className="note info mt8">Nie ma jeszcze cennika, więc ceny się nie policzą. Wejdź w zakładkę <button className="lnk" onClick={() => go('cennik')}>Cennik</button> i wgraj przykładowy.</div>}
    {!o ? <div className="card mt8"><div className="empty"><b>Nie ma tej oferty</b>Mogła zostać zamknięta dawno temu. Wróć do <button className="lnk" onClick={() => go('zlecenia')}>Zleceń</button>.</div></div>
      : <div className="card pad mt8"><EdytorOferty key={o.id} o={o} d={d} /></div>}
  </main>;
}

const PUSTA: Pozycja = { pomieszczenie: null, produkt: null, tkanina: null, szer_cm: null, wys_cm: null, ilosc: 1, dodatki: [], uwagi: null, cena_reczna: null };

function EdytorOferty({ o, d }: { o: Oferta; d: Data }) {
  const { act, ask, go, niezapisane } = useP();
  const edyt = ['szkic', 'gotowa'].includes(o.status);
  const [f, setF] = useState({ klient: o.klient, pozycje: o.pozycje, montaz: o.montaz, rabat_pct: o.rabat_pct, rabat_zl: o.rabat_zl, vat_pct: o.vat_pct, vat_reczny: o.vat_reczny, wazna_dni: o.wazna_dni, uwagi: o.uwagi });
  const [dirty, setDirty] = useState(false);
  const [marza, setMarza] = useState(false);
  const [wyslij, setWyslij] = useState(false);
  // wyjście z oferty z niezapisanymi zmianami: panel najpierw pyta
  useEffect(() => { niezapisane.current = dirty; return () => { niezapisane.current = false; }; }, [dirty, niezapisane]);
  const [w, setW] = useState<Wyliczenie>(o.wyliczenie);
  // odświeżanie na żywo: gdy ktoś (np. bot) zmieni ofertę, a my nic nie edytujemy, bierzemy nową wersję
  useEffect(() => { if (!dirty) { setF({ klient: o.klient, pozycje: o.pozycje, montaz: o.montaz, rabat_pct: o.rabat_pct, rabat_zl: o.rabat_zl, vat_pct: o.vat_pct, vat_reczny: o.vat_reczny, wazna_dni: o.wazna_dni, uwagi: o.uwagi }); setW(o.wyliczenie); } }, [o.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setDirty(true); };
  const setPoz = (i: number, p: Partial<Pozycja>) => set({ pozycje: f.pozycje.map((x, j) => j === i ? { ...x, ...p } : x) });
  const zapisz = async () => { const r = await act('zapisz' + o.id, 'oferta-zapisz', { id: o.id, ...f }, { ok: 'Zapisane i przeliczone' }); if (r) { setW(r.wyliczenie); setDirty(false); } return r; };
  const k = d.cennik;
  // wyłączone cenniki nie liczą cen, więc nie proponujemy ich produktów
  const listy = k.lists.filter(l => l.active);
  const produkty = k.products.filter(p => listy.some(l => l.id === p.price_list_id));
  const procentowe = f.pozycje.filter(p => listy.some(l => l.montaz_pct && !l.montaz_w_cenie && produkty.some(x => x.price_list_id === l.id && x.code.toLowerCase() === (p.produkt ?? '').toLowerCase())));
  // stawka z oferty dotyczy tylko pozycji, których cennik nie ma własnych stawek VAT
  const maStawke = (p: Pozycja) => { const l = listy.find(x => produkty.some(y => y.price_list_id === x.id && y.code.toLowerCase() === (p.produkt ?? '').toLowerCase())); return l && (f.klient.firma ? l.vat_firma : l.vat_osoba) != null; };
  const vatOferty = !f.pozycje.length || f.pozycje.some(p => !maStawke(p)), vatCennika = f.pozycje.some(maStawke);
  return <>
    <div className="row nowrap"><span className={'pill os-' + o.status}>{STATUS_OFERTY[o.status]}</span>{o.z_telegrama && <span className="pill tg">z Telegrama</span>}</div>
    <h2 className="mt8">{o.nr ? `Oferta ${nrOferty(o)}` : 'Szkic oferty'}</h2>
    <p className="meta">{o.autor ? `${o.autor} · ` : ''}zmieniona {temu(o.updated_at)}{o.zlecenie_nr ? ` · zlecenie nr ${o.zlecenie_nr}` : ''}</p>

    {o.status === 'szkic' && o.pytanie && <div className="note mt8">❓ Bot czeka na odpowiedź: <b>{o.pytanie}</b></div>}

    <div className="sec"><h3>Klient</h3>
      <WyborKlienta k={f.klient} disabled={!edyt} onChange={kl => set({ klient: kl })} />
    </div>

    <div className="sec"><h3>Pozycje</h3>
      {w?.z_sum && !dirty && <div className="note mt8">⚠️ <b>{Z_SUM_SZEF}</b></div>}
      {f.pozycje.map((p, i) => {
        const prod = produkty.find(x => x.code.toLowerCase() === (p.produkt ?? '').toLowerCase());
        const tk = prod ? k.fabrics.filter(t => t.price_list_id === prod.price_list_id && (!t.products.length || t.products.includes(prod.code))) : [];
        const dod = prod ? k.extras.filter(e => !e.usluga && (e.product_id === prod.id || (!e.product_id && e.price_list_id === prod.price_list_id))) : [];
        const r = w?.pozycje?.[i];
        return <div key={i} className="poz">
          <div className="row between"><b>{i + 1}.</b>
            <input className="in sm grow" placeholder="Pomieszczenie (np. salon)" value={p.pomieszczenie ?? ''} disabled={!edyt} onChange={e => setPoz(i, { pomieszczenie: e.target.value || null })} />
            {edyt && <button className="btn xs" onClick={() => set({ pozycje: f.pozycje.filter((_, j) => j !== i) })} aria-label="Usuń pozycję">Usuń</button>}</div>
          <select className={'in mt6' + (!prod ? ' err' : '')} value={prod?.code ?? (p.produkt ?? '')} disabled={!edyt} onChange={e => setPoz(i, { produkt: e.target.value || null, tkanina: null, dodatki: [] })}>
            {!prod && <option value={p.produkt ?? ''}>{p.produkt ? `„${p.produkt}” (nie ma w cenniku)` : 'Wybierz produkt…'}</option>}
            {listy.map(l => <optgroup key={l.id} label={`${l.supplier}: ${l.name}`}>{produkty.filter(x => x.price_list_id === l.id).map(x => <option key={x.id} value={x.code}>{x.name} ({x.code})</option>)}</optgroup>)}
          </select>
          {tk.length > 0 && <select className={'in mt6' + (!tk.some(t => t.code === p.tkanina) && tk.some(t => t.grupa) ? ' err' : '')} value={p.tkanina ?? ''} disabled={!edyt} onChange={e => setPoz(i, { tkanina: e.target.value || null })}>
            <option value="">{prod?.tryb === 'szt' ? 'Model…' : 'Tkanina / kolor…'}</option>
            {tk.map(t => <option key={t.code} value={t.code}>{t.name}{t.grupa && prod?.tryb !== 'szt' ? ` · gr. ${t.grupa}` : ''}{t.max_w ? ` · do ${t.max_w} cm` : ''}</option>)}
          </select>}
          {p.razem_m2 != null && p.szer_cm == null && p.wys_cm == null && <div className="dims mt6" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <label>razem m² (bez wymiarów)<PoleLiczba value={p.razem_m2} disabled={!edyt} onChange={v => setPoz(i, { razem_m2: v ?? 0 })} /></label>
            <label>napędów razem<PoleLiczba calkowita value={p.napedow} disabled={!edyt} onChange={v => setPoz(i, { napedow: v })} /></label></div>}
          <div className="dims mt6">
            {prod?.tryb !== 'szt' && <><label>szer. cm<PoleLiczba value={p.szer_cm} disabled={!edyt} onChange={v => setPoz(i, { szer_cm: v })} /></label>
            <span className="x">×</span>
            <label>wys. cm<PoleLiczba value={p.wys_cm} disabled={!edyt} onChange={v => setPoz(i, { wys_cm: v })} /></label></>}
            <label>szt.<PoleLiczba calkowita value={p.ilosc} disabled={!edyt} onChange={v => setPoz(i, { ilosc: v })} /></label>
            {p.cena_brutto != null
              ? <label title="Cena podana botowi: brutto za sztukę. Wyczyść, żeby wrócić do cennika.">cena brutto<PoleLiczba placeholder="z cennika" value={p.cena_brutto} disabled={!edyt} onChange={v => setPoz(i, { cena_brutto: v })} /></label>
              : <label title="Wpisz, żeby nadpisać cenę z cennika (netto za sztukę, bez VAT)">cena ręczna<PoleLiczba placeholder="z cennika" value={p.cena_reczna} disabled={!edyt} onChange={v => setPoz(i, { cena_reczna: v })} /></label>}
          </div>
          {dod.length > 0 && <div className="chips mt6">{dod.map(x => <button key={x.code} className="chip sm" disabled={!edyt} aria-pressed={p.dodatki.includes(x.code)}
            onClick={() => setPoz(i, { dodatki: p.dodatki.includes(x.code) ? p.dodatki.filter(c => c !== x.code) : [...p.dodatki, x.code] })}>{x.name}</button>)}</div>}
          {p.uwagi && <small className="meta">📝 {p.uwagi}</small>}
          {r && !dirty && <div className="pcena">
            {r.razem != null ? <><span>{(r.bez_napedu ?? r).ile ?? r.ilosc} × {zl((r.bez_napedu ?? r).cena_jedn)}</span><b>{zl((r.bez_napedu ?? r).razem)}</b></> : <span className="warn">{r.braki[0] ?? 'cena do uzupełnienia'}</span>}
            {r.napedy?.map(n => <Fragment key={n.code}><span>{n.name}: {n.ile ?? r.ilosc} × {zl(n.cena_jedn)}</span><b>{zl(n.razem)}</b></Fragment>)}
            {r.m2 && <small>powierzchnia {opisM2Pozycji(r)}</small>}
            <small>{r.zrodlo}{r.vat != null ? ` · VAT ${r.vat}%` : ''}{inneDodatki(r).length ? ` · dodatki: ${inneDodatki(r).map(x => `${x.name} ${zl(x.kwota)}`).join(', ')}` : ''}</small>
            {r.uwagi.map(u => <small key={u} className="warn">⚠️ {u}</small>)}
          </div>}
        </div>;
      })}
      {edyt && <button className="btn sm mt8" onClick={() => set({ pozycje: [...f.pozycje, { ...PUSTA }] })}>+ Dodaj pozycję</button>}
    </div>

    <div className="sec"><h3>Warunki</h3>
      {procentowe.length > 0 && <p className="meta">Montaż rolet zewnętrznych jest doliczany zawsze{procentowe.length < f.pozycje.length ? '. Wybór poniżej dotyczy pozostałych pozycji.' : '.'}</p>}
      {(!procentowe.length || procentowe.length < f.pozycje.length) && <div className="seg mini">{([[true, 'Z montażem'], [false, 'Bez montażu'], [null, 'Nie wiadomo']] as [boolean | null, string][]).map(([v, l]) =>
        <button key={String(v)} disabled={!edyt} aria-pressed={f.montaz === v} onClick={() => set({ montaz: v })}>{l}</button>)}</div>}
      <div className="g2">
        <div><label className="f">Rabat %</label><PoleLiczba placeholder="0" value={f.rabat_pct || null} disabled={!edyt} onChange={v => set({ rabat_pct: v ?? 0 })} /></div>
        <div><label className="f">Rabat w zł (brutto)</label><PoleLiczba placeholder="0" value={f.rabat_zl || null} disabled={!edyt} onChange={v => set({ rabat_zl: v ?? 0 })} /></div>
        {f.wazna_dni != null && <div><label className="f">Ważna dni</label><PoleLiczba calkowita placeholder="jak w ustawieniach" value={f.wazna_dni} disabled={!edyt} onChange={v => set({ wazna_dni: v })} /></div>}
        {f.vat_reczny != null && <div><label className="f">VAT całej oferty</label><select className="in" value={f.vat_reczny} disabled={!edyt} onChange={e => set({ vat_reczny: e.target.value === '' ? null : Number(e.target.value) })}><option value="">Dobierz sam</option>{[0, 5, 8, 23].map(v => <option key={v} value={v}>{v}%</option>)}</select></div>}
        {vatOferty && f.vat_reczny == null && <div><label className="f">{vatCennika ? 'VAT pozostałych pozycji' : 'VAT'}</label><select className="in" value={f.vat_pct} disabled={!edyt} onChange={e => set({ vat_pct: Number(e.target.value) })}><option value={8}>8% (montaż w mieszkaniu)</option><option value={23}>23%</option><option value={0}>0%</option></select></div>}
      </div>
      {vatCennika && f.vat_reczny == null && <p className="meta">VAT dobiera się sam według produktu i klienta ({f.klient.firma ? 'firma' : 'osoba prywatna'}).</p>}
      <label className="f">Uwagi na ofercie</label>
      <textarea className="in" style={{ minHeight: 60 }} value={f.uwagi} disabled={!edyt} onChange={e => set({ uwagi: e.target.value })} placeholder="np. termin realizacji 3 tygodnie" />
    </div>

    <div className={'sumbox' + (dirty ? ' stale' : '')}>
      {dirty ? <p className="meta">Zmiany niezapisane. Kliknij „Zapisz i przelicz”.</p> : <>
        {w && opisM2(w) && <div className="row between"><b>{opisM2(w)}</b></div>}
        {w?.montaz && <div className="row between"><span>Montaż ({w.montaz.ilosc} szt.{w.montaz.pct?.length === 1 ? `, ${w.montaz.pct[0]}% ceny` : ''})</span><span>{zl(w.montaz.razem)}</span></div>}
        {w && montazWCenie(w) && <div className="row between"><span>{montazWCenie(w)}</span></div>}
        {opisRabatu(o) && <div className="row between"><span>{opisRabatu(o)}</span><span>−{zl(w?.rabat)}</span></div>}
        <div className="row between"><span>Netto</span><span>{zl(w?.netto)}</span></div>
        {w && stawkiVat(w, o.vat_pct).map((s, _, a) => <div key={s.stawka} className="row between"><span>VAT {s.stawka}%{a.length > 1 ? ` od ${zl(s.netto)}` : ''}</span><span>{zl(s.vat)}</span></div>)}
        <div className="row between tot"><b>Razem brutto</b><b>{zl(w?.brutto)}</b></div>
        {w && opisGwarancji(w) && <p className="gwar mt6">🛡 {opisGwarancji(w)}</p>}
        {w?.marza != null && <div className="row between meta"><button className="lnk marza" aria-expanded={marza} onClick={() => setMarza(!marza)}>{marza ? 'Ukryj marżę' : 'Pokaż marżę'}</button>{marza && <span>{zl(w.marza)}</span>}</div>}
        {w?.do_uzupelnienia > 0 && <p className="warn mt6">⚠️ Bez ceny: {w.do_uzupelnienia} poz. Wpisz cenę ręcznie albo popraw wymiar.</p>}
        {w?.braki?.length > 0 && <ul className="braki">{w.braki.map(b => <li key={b}>{b}</li>)}</ul>}
      </>}
    </div>

    <div className="row mt12 stickybar">
      {edyt && (dirty || o.status === 'szkic') && <Btn k={'zapisz' + o.id} cls={dirty ? 'pri' : ''} disabled={!dirty} onClick={zapisz}>Zapisz i przelicz</Btn>}
      {o.status === 'szkic' && <Btn k={'zatw' + o.id} cls="pri" disabled={dirty || !w?.kompletna && w?.braki?.some(b => !/montażem/.test(b))}
        onClick={() => act('zatw' + o.id, 'oferta-zatwierdz', { id: o.id }, { ok: 'Oferta zatwierdzona: klient i zlecenie dodane' })}>✓ Zatwierdź</Btn>}
      {['gotowa', 'wyslana', 'przyjeta'].includes(o.status) && <button className="btn pri" disabled={dirty} onClick={() => setWyslij(true)}>Wyślij klientowi</button>}
      <a className="btn" href={`/api/oferta/${o.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
      {o.status === 'szkic' && <button className="btn bad" onClick={() => ask({ title: 'Odrzucić ten szkic oferty?', text: 'Zniknie z listy w toku. W Telegramie znikną przyciski.', yes: 'Odrzuć', bad: true, onYes: () => act('odrz' + o.id, 'oferta-odrzuc', { id: o.id }, { ok: 'Odrzucone' }).then(() => o.order_id ? go('zlecenia', o.order_id) : go('dzis')) })}>Odrzuć</button>}
      {['gotowa', 'wyslana'].includes(o.status) && <>
        <Btn k={'prz' + o.id} cls="ok" onClick={() => act('prz' + o.id, 'oferta-status', { id: o.id, status: 'przyjeta' }, { ok: 'Przyjęta: zlecenie przesunięte dalej' })}>Klient przyjął</Btn>
        <Btn k={'odr' + o.id} cls="bad" onClick={() => act('odr' + o.id, 'oferta-status', { id: o.id, status: 'odrzucona' }, { ok: 'Oznaczona jako odrzucona' })}>Odrzucił</Btn>
      </>}
      {['wyslana', 'przyjeta'].includes(o.status) && <Btn k={'kor' + o.id} onClick={async () => { const r = await act('kor' + o.id, 'oferta-korekta', { id: o.id }, { ok: 'Szkic korekty: popraw i zatwierdź' }); if (r?.id) go('oferty', r.id); }}>Korekta</Btn>}
      {['gotowa', 'wyslana', 'przyjeta', 'odrzucona'].includes(o.status) && <button className="btn bad" onClick={() => ask({ title: `Anulować ofertę ${nrOferty(o)}?`,
        text: o.status === 'przyjeta' ? 'Oferta przestanie obowiązywać. Zlecenie wróci na „wycena” tylko wtedy, gdy materiał nie jest jeszcze zamówiony. Jeśli chcesz coś zmienić, użyj raczej „Korekta”.' : 'Oferta przestanie obowiązywać i będzie w historii zlecenia na szaro.',
        yes: 'Anuluj ofertę', bad: true, onYes: () => act('anul' + o.id, 'oferta-status', { id: o.id, status: 'anulowana' }, { ok: 'Oferta anulowana' }) })}>Anuluj ofertę</button>}
    </div>

    {wyslij && <WyslijOferte o={o} zamknij={() => setWyslij(false)} />}

    {o.status !== 'szkic' && <ZadaniaKarty d={d} offerId={o.id} odswiez={o.updated_at} />}

    {o.photo_ids.length > 0 && <div className="sec"><h3>Zdjęcia z pomiaru</h3><Galeria urls={o.photo_ids.map(id => d.zdjecia[id])} /></div>}

    {o.rozmowa.length > 0 && <div className="sec"><h3>Rozmowa z botem</h3>
      <div className="chatlog">{o.rozmowa.map((r, i) => <div key={i} className={'msg ' + (r.kto === 'bot' ? 'bot' : 'me')}>
        <span>{r.rodzaj === 'glos' ? '🎙 ' : r.rodzaj === 'zdjecie' ? '📷 ' : ''}{r.tekst}</span><small>{temu(r.at)}</small></div>)}</div>
    </div>}
  </>;
}

/** Klient w ofercie: pola + podpowiedzi z bazy (po telefonie albo nazwisku). */
function WyborKlienta({ k, onChange, disabled }: { k: Klient; onChange: (k: Klient) => void; disabled?: boolean }) {
  const [hints, setHints] = useState<{ id: string; name: string; phone: string; address: string; firma: boolean }[]>([]);
  const [focus, setFocus] = useState(false);
  const fraza = (k.telefon && k.telefon.replace(/\D/g, '').length >= 5 ? k.telefon : k.imie_nazwisko) ?? '';
  useEffect(() => {
    if (!focus || fraza.trim().length < 3) { setHints([]); return; }
    const t = setTimeout(() => api('klient-szukaj', { q: fraza }).then(setHints).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [fraza, focus]);
  return <div className="cpick" onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}>
    <div className="g2">
      <input className="in" placeholder={k.firma ? 'Nazwa firmy' : 'Imię i nazwisko'} value={k.imie_nazwisko ?? ''} disabled={disabled} onChange={e => onChange({ ...k, imie_nazwisko: e.target.value })} />
      <input className="in" placeholder="Telefon" inputMode="tel" value={k.telefon ?? ''} disabled={disabled} onChange={e => onChange({ ...k, telefon: e.target.value })} />
    </div>
    <input className="in mt6" placeholder="Adres montażu" value={k.adres ?? ''} disabled={disabled} onChange={e => onChange({ ...k, adres: e.target.value })} />
    <OsobaFirma v={!!k.firma} disabled={disabled} set={firma => onChange({ ...k, firma })} />
    {focus && hints.length > 0 && <ul className="cpick-list">{hints.map(h => <li key={h.id} onMouseDown={() => { onChange({ imie_nazwisko: h.name, telefon: h.phone, adres: h.address || k.adres, firma: h.firma }); setHints([]); }}>
      <b>{h.name}</b> <span className="meta">{[h.phone, h.address].filter(Boolean).join(' · ')}</span></li>)}
      <li className="cpick-new meta">Klient z bazy: kliknij, żeby podstawić</li></ul>}
  </div>;
}

function OsobaFirma({ v, set, disabled }: { v: boolean; set: (firma: boolean) => void; disabled?: boolean }) {
  return <div className="seg mini mt6" role="group" aria-label="Rodzaj klienta">{([[false, 'Osoba prywatna'], [true, 'Firma']] as const).map(([x, l]) =>
    <button key={l} type="button" disabled={disabled} aria-pressed={v === x} onClick={() => set(x)}>{l}</button>)}</div>;
}

// ======================= ZLECENIA =======================
export function Zlecenia({ d, flash }: { d: Data; flash: Set<string> }) {
  const { act, go, sel } = useP();
  const zmienEtap = useZmienEtap();
  const rola = d.user.role, ogr = rola === 'zaklad' || rola === 'monter';
  const [etap, setEtap] = useState<string>('w_toku');
  const [edyt, setEdyt] = useState<string | null>(null);
  const pusteZ = { name: '', phone: '', title: '', address: '', pomiar: '', kto: d.ludzie.find(l => l.role === 'wlasciciel')?.id ?? '' };
  // formularz „Ktoś zadzwonił” ma swój adres (#zlecenia/nowe), więc otwiera go też „Dodaj” z dowolnego ekranu
  const noweOtwarte = sel === 'nowe' && !ogr;
  const [nowe, setNowe] = useState(pusteZ);
  const lista = d.zlecenia.filter(z => etap === 'w_toku' ? !['zamontowane', 'anulowane'].includes(z.stage) : z.stage === etap);
  const ile = (s: string) => d.zlecenia.filter(z => z.stage === s).length;
  const imie = (id: string | null) => d.ludzie.find(l => l.id === id)?.name;
  // z „Dziś” (#zlecenia/<id>): pokaż i podświetl to zlecenie
  useEffect(() => { if (sel) { if (!lista.some(z => z.id === sel)) setEtap('w_toku'); setTimeout(() => document.getElementById('z-' + sel)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50); } }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const dozwolone = (z: typeof d.zlecenia[number]) => rola === 'zaklad' ? [z.stage, 'produkcja', 'gotowe_do_montazu'] : rola === 'monter' ? [z.stage, 'zamontowane', ...(z.stage === 'zamontowane' ? ['gotowe_do_montazu'] : [])] : ETAPY.map(([k]) => k);
  const termin = (z: typeof d.zlecenia[number], rodzaj: 'pomiar' | 'montaz') => {
    const at = rodzaj === 'pomiar' ? z.pomiar_at : z.montaz_at, kto = imie(rodzaj === 'pomiar' ? z.pomiar_user : z.montaz_user);
    const wolno = !ogr || (rola === 'monter' && rodzaj === 'montaz');
    if (!at && (!wolno || (rodzaj === 'montaz' && !['gotowe_do_montazu', 'produkcja', 'material_zamowiony', 'zaakceptowana'].includes(z.stage)) || (rodzaj === 'pomiar' && !['zapytanie', 'pomiar'].includes(z.stage)))) return null;
    if (edyt === rodzaj + z.id) return <TerminEdit z={z} rodzaj={rodzaj} d={d} onDone={() => setEdyt(null)} />;
    return <span className="trm">{rodzaj === 'pomiar' ? '📏 Pomiar' : '🔧 Montaż'}: {at ? <b>{kiedy(at)}</b> : <span className="bad">brak terminu</span>}{kto && at ? ` · ${kto}` : ''}
      {wolno && <button className="lnk sm" onClick={() => setEdyt(rodzaj + z.id)}>{at ? 'zmień' : 'umów'}</button>}</span>;
  };
  const wybrane = d.zlecenia.find(z => z.id === sel) ?? null;
  const otworz = (e: React.MouseEvent, id: string) => { if ((e.target as HTMLElement).closest('button,select,a,input,textarea,label')) return; go('zlecenia', id === sel ? undefined : id); };
  return <div className={'app' + (wybrane ? '' : ' nosel')}><div className="main">
    <div className="filters">
      <button className="chip" aria-pressed={etap === 'w_toku'} onClick={() => setEtap('w_toku')}>Wszystkie w toku<span className="ccount">{d.zlecenia.filter(z => !['zamontowane', 'anulowane'].includes(z.stage)).length}</span></button>
      {rola === 'monter' && ile('zamontowane') > 0 && <button className="chip" aria-pressed={etap === 'zamontowane'} onClick={() => setEtap('zamontowane')}>Zamontowane<span className="ccount">{ile('zamontowane')}</span></button>}
      {ile('anulowane') > 0 && <button className="chip" aria-pressed={etap === 'anulowane'} onClick={() => setEtap('anulowane')}>Anulowane<span className="ccount">{ile('anulowane')}</span></button>}
      <span className="sp" />
      {!ogr && <button className="btn pri" onClick={() => go('zlecenia', 'nowe')}>+ Nowe zapytanie</button>}
    </div>
    {noweOtwarte && <div className="card pad mb10">
      <h3 className="mt0">Nowe zapytanie</h3>
      <div className="g2"><input className="in" placeholder="Klient: imię i nazwisko" value={nowe.name} onChange={e => setNowe({ ...nowe, name: e.target.value })} />
        <input className="in" placeholder="Telefon" inputMode="tel" value={nowe.phone} onChange={e => setNowe({ ...nowe, phone: e.target.value })} /></div>
      <input className="in mt6" placeholder="Czego dotyczy (np. rolety dzień-noc, 5 okien)" value={nowe.title} onChange={e => setNowe({ ...nowe, title: e.target.value })} />
      <input className="in mt6" placeholder="Adres pomiaru" value={nowe.address} onChange={e => setNowe({ ...nowe, address: e.target.value })} />
      <div className="g2 mt6">
        <label className="fld">Termin pomiaru<input className="in" type="datetime-local" value={nowe.pomiar} onChange={e => setNowe({ ...nowe, pomiar: e.target.value })} /></label>
        <label className="fld">Kto jedzie<select className="in" value={nowe.kto} onChange={e => setNowe({ ...nowe, kto: e.target.value })}>
          {d.ludzie.filter(l => ['wlasciciel', 'biuro'].includes(l.role)).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      </div>
      {!nowe.pomiar && <p className="meta mt6">Bez terminu zapytanie trafi do „Dziś” jako „do umówienia pomiaru”.</p>}
      <div className="row mt8"><Btn k="zl-nowe" cls="pri" onClick={async () => { if (await act('zl-nowe', 'zlecenie-nowe', { title: nowe.title, address: nowe.address, klient: { imie_nazwisko: nowe.name, telefon: nowe.phone, adres: nowe.address }, pomiar_at: nowe.pomiar ? new Date(nowe.pomiar).toISOString() : null, pomiar_user: nowe.kto || null }, { ok: nowe.pomiar ? 'Zapytanie dodane, pomiar umówiony' : 'Zapytanie dodane' })) { setNowe(pusteZ); go('zlecenia'); } }}>Dodaj</Btn>
        <button className="btn" onClick={() => { setNowe(pusteZ); go('zlecenia'); }}>Anuluj</button></div>
    </div>}
    {!ogr && <div className="etapy-pasek">{ETAPY.slice(0, 8).map(([k, l]) => <button key={k} className={'ep st-' + k} aria-pressed={etap === k} onClick={() => setEtap(etap === k ? 'w_toku' : k)}><b>{ile(k)}</b><span>{l}</span></button>)}</div>}
    {!lista.length ? <div className="card"><div className="empty"><b>Brak zleceń</b>{ogr ? 'Nic tu teraz nie ma.' : 'Zlecenie zaczyna się od zapytania albo powstaje samo po zatwierdzeniu oferty.'}</div></div> :
      <div className="cards">{lista.map(z => <article key={z.id} id={'z-' + z.id} aria-current={z.id === sel} onClick={e => otworz(e, z.id)} className={'card pad zcard klik st-' + z.stage + (flash.has(z.id) ? ' flash' : '')}>
        <div className="zhead">
          <div className="grow"><span className="meta">nr {z.nr}</span> <b className="zt">{z.title || '—'}</b></div>
          <select className={'in sm auto stsel st-' + z.stage} value={z.stage} aria-label="Etap" disabled={dozwolone(z).length < 2} onChange={e => zmienEtap(z, e.target.value)}>
            {ETAPY.filter(([k]) => dozwolone(z).includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <div className="kv">
          {z.client_name && <span>👤 {z.client_id && !ogr ? <button className="lnk" onClick={() => go('klienci', z.client_id!)}><b>{z.client_name}</b></button> : <b>{z.client_name}</b>}{z.client_phone ? <> · <a href={`tel:${z.client_phone}`}>{z.client_phone}</a></> : ''}</span>}
          {z.address && <span>📍 {z.address}</span>}
          {z.zdjecia > 0 && <span>📷 {z.zdjecia}</span>}{z.opisy > 0 && <span title="Opisy w dokumentacji">📝 {z.opisy}</span>}
          <span>etap od {temu(z.stage_changed_at)}</span>
        </div>
        <div className="kv mt6">{termin(z, 'pomiar')}{termin(z, 'montaz')}</div>
        {ogr && z.pozycje.length > 0 && <ul className="poz">{z.pozycje.map((p, i) => <li key={i}><b>{p.ilosc}×</b> {p.nazwa}{p.opis.includes(',') ? ' – ' + p.opis.replace(/^[^,]+, ?/, '') : ''}{p.dodatki.length ? `, ${p.dodatki.join(', ').toLowerCase()}` : ''}</li>)}</ul>}
        {z.oferty?.length ? <div className="row mt8">{z.oferty.map(o => <button key={o.id} className="chip sm" onClick={() => go('oferty', o.id)}>Oferta {o.nr ?? 'szkic'} · {STATUS_OFERTY[o.status]} · {zl(o.brutto, false)}</button>)}</div> : null}
      </article>)}</div>}
    </div>
    {wybrane && <>
      <div className="backdrop hide-l" onClick={() => go('zlecenia')} />
      <aside className="side"><button className="close" aria-label="Zamknij" onClick={() => go('zlecenia')}>×</button>
        <KartaZlecenia z={wybrane} d={d} termin={termin} dozwolone={dozwolone(wybrane)} /></aside>
    </>}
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
  return <div className="sec">
    <div className="row between"><h3 className="mt0">Oferty{h.length > 1 ? <span className="ccount">{h.length}</span> : null}</h3>
      <Btn k={'of' + z.id} cls="sm" onClick={nowa}>+ Oferta</Btn></div>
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
  'Status oferty': x => `Oferta${x?.nr ? ' nr ' + x.nr : ''}: ${STATUS_OFERTY[x?.status] ?? x?.status}`,
};

function KartaZlecenia({ z, d, termin, dozwolone }: { z: Data['zlecenia'][number]; d: Data; termin: (z: Data['zlecenia'][number], r: 'pomiar' | 'montaz') => React.ReactNode; dozwolone: string[] }) {
  const { act, go } = useP();
  const zmienEtap = useZmienEtap();
  const ogr = d.user.role === 'zaklad' || d.user.role === 'monter';
  const [karta, setKarta] = useState<{ historia: { at: string; actor: string; action: string; details: any }[]; zdjecia: string[]; zdjecia_ukryte?: boolean; dokumentacja: Wpis[] } | null>(null);
  const [edit, setEdit] = useState<null | { title: string; address: string; note: string }>(null);
  useEffect(() => { setEdit(null); api('zlecenie-karta', { id: z.id }).then(setKarta).catch(() => setKarta({ historia: [], zdjecia: [], dokumentacja: [] })); }, [z.id, z.stage, z.pomiar_at, z.montaz_at, z.updated_at]);
  return <>
    <span className={'pill stsel st-' + z.stage}>{ETAP_PL[z.stage]}</span>
    <h2>Zlecenie nr {z.nr}</h2>
    {edit ? <div className="mt8">
      <input className="in" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} placeholder="Czego dotyczy" />
      <input className="in mt6" value={edit.address} onChange={e => setEdit({ ...edit, address: e.target.value })} placeholder="Adres" />
      <textarea className="in mt6" rows={3} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} placeholder="Notatka (np. 3 piętro bez windy, parapet)" />
      <div className="row mt8"><Btn k="zl-zap" cls="pri" onClick={async () => { if (await act('zl-zap', 'zlecenie-zapisz', { id: z.id, ...edit }, { ok: 'Zapisane' })) setEdit(null); }}>Zapisz</Btn>
        <button className="btn" onClick={() => setEdit(null)}>Anuluj</button></div>
    </div> : <>
      <p className="big mt6">{z.title || '—'}</p>
      {z.note && <p className="pre meta">{z.note}</p>}
      {!ogr && <button className="lnk sm" onClick={() => setEdit({ title: z.title, address: z.address, note: z.note })}>Edytuj opis, adres i notatkę</button>}
    </>}

    <div className="sec"><h3>Klient</h3>
      <div className="kv">{z.client_name && (z.client_id && !ogr ? <button className="lnk" onClick={() => go('klienci', z.client_id!)}><b>{z.client_name}</b></button> : <b>{z.client_name}</b>)}
        {z.client_phone && <a href={`tel:${z.client_phone}`}>📞 {z.client_phone}</a>}
        {z.address && <a href={`https://maps.google.com/?q=${encodeURIComponent(z.address)}`} target="_blank" rel="noreferrer">📍 {z.address}</a>}</div>
    </div>

    <div className="sec"><h3>Etap i terminy</h3>
      <select className={'in sm auto stsel st-' + z.stage} value={z.stage} aria-label="Etap" disabled={dozwolone.length < 2} onChange={e => zmienEtap(z, e.target.value)}>
        {ETAPY.filter(([k]) => dozwolone.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <div className="kv mt8" style={{ flexDirection: 'column', gap: 6 }}>{termin(z, 'pomiar')}{termin(z, 'montaz')}</div>
    </div>

    {z.pozycje.length > 0 && <div className="sec"><h3>Do zrobienia</h3>
      <ul className="poz">{z.pozycje.map((p, i) => <li key={i}><b>{p.ilosc}×</b> {p.nazwa}{p.opis.includes(',') ? ' – ' + p.opis.replace(/^[^,]+, ?/, '') : ''}{p.dodatki.length ? `, ${p.dodatki.join(', ').toLowerCase()}` : ''}</li>)}</ul></div>}

    {!ogr && <OfertyZlecenia z={z} />}

    {!ogr && <ZadaniaKarty d={d} orderId={z.id} odswiez={z.updated_at} />}

    {karta?.zdjecia.length ? <div className="sec"><h3>Zdjęcia z pomiaru</h3>
      <Galeria urls={karta.zdjecia} />
      {!ogr && <p className="meta mt6">{karta.zdjecia_ukryte ? '🔒 Zakład i monter nie widzą zdjęć z cenami.' : 'Zakład i monter widzą te zdjęcia.'} <button className="lnk sm" onClick={() => act('pc' + z.id, 'pomiar-ceny', { order_id: z.id, z_cenami: !karta.zdjecia_ukryte }, { ok: 'Zapisane' })}>{karta.zdjecia_ukryte ? 'Pokaż im' : 'Ukryj'}</button></p>}</div> : null}

    <Dokumentacja key={z.id} z={z} wpisy={karta?.dokumentacja ?? null} ogr={ogr} />

    <div className="sec"><h3>Historia</h3>
      {!karta ? <span className="sk" style={{ height: 60 }} /> : !karta.historia.length ? <p className="meta">Brak wpisów.</p> :
        <ul className="hist">{karta.historia.map((h, i) => <li key={i}><span className="meta">{kiedy(h.at)}</span> {(AKCJA_HIST[h.action] ?? (() => h.action))(h.details)}<small> · {h.actor.replace(/^telegram:/, '📱 ')}</small></li>)}</ul>}
    </div>
  </>;
}

// ======================= KLIENCI =======================
export function Klienci({ d }: { d: Data }) {
  const { act, go, sel } = useP();
  const [szukaj, setSzukaj] = useState('');
  const [seg, setSeg] = useState<'wszyscy' | 'stali' | 'nowi' | 'dawno'>('wszyscy');
  const [karta, setKarta] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const teraz = Date.now();
  const typ = (k: Data['klienci'][number]) => k.zlecenia >= 2 ? 'stali' : (teraz - +new Date(k.created_at) < 30 * 864e5 ? 'nowi' : k.ostatnie && teraz - +new Date(k.ostatnie) > 365 * 864e5 ? 'dawno' : '');
  const tel = szukaj.replace(/\D/g, '');
  const lista = d.klienci.filter(k => (seg === 'wszyscy' || typ(k) === seg) &&
    (!szukaj.trim() || (tel.length >= 3 && k.phone.replace(/\D/g, '').includes(tel)) || `${k.name} ${k.address}`.toLowerCase().includes(szukaj.toLowerCase())));
  useEffect(() => { if (sel) api('klient-karta', { id: sel }).then(setKarta).catch(() => setKarta(null)); else setKarta(null); }, [sel, d.klienci.find(k => k.id === sel)?.zlecenia]); // eslint-disable-line react-hooks/exhaustive-deps
  const nowy = () => setEdit({ name: '', phone: '', email: '', address: '', note: '', firma: false });
  return <div className={'app' + (sel ? '' : ' nosel')}>
    <div className="main">
      <div className="filters">
        <input className="search grow" placeholder="Szukaj: telefon, imię i nazwisko, adres" value={szukaj} onChange={e => setSzukaj(e.target.value)} />
        <button className="btn pri" onClick={nowy}>+ Nowy klient</button>
      </div>
      <div className="filters chips">{([['wszyscy', 'Wszyscy'], ['stali', 'Stali'], ['nowi', 'Nowi (30 dni)'], ['dawno', 'Dawno nie było']] as const).map(([k, l]) =>
        <button key={k} className="chip" aria-pressed={seg === k} onClick={() => setSeg(k)}>{l}<span className="ccount">{k === 'wszyscy' ? d.klienci.length : d.klienci.filter(x => typ(x) === k).length}</span></button>)}</div>
      {edit && !edit.id && <FormKlienta v={edit} set={setEdit} onSave={async () => { const r = await act('kl-zap', 'klient-zapisz', edit, { ok: 'Zapisane' }); if (r) { setEdit(null); go('klienci', r.id); } }} />}
      {!lista.length ? <div className="card"><div className="empty"><b>{szukaj ? 'Nikogo nie znalazłem' : 'Brak klientów'}</b>Klienci dodają się sami przy zatwierdzaniu ofert.</div></div> :
        <div className="cards">{lista.map(k => <button key={k.id} className="vcard ccard" aria-current={k.id === sel} onClick={() => go('klienci', k.id === sel ? undefined : k.id)}>
          <div className="who"><b>{k.name}</b><small>{[k.phone, k.address].filter(Boolean).join(' · ') || '—'}</small>
            <div className="tags">{k.firma && <span className="ctag">firma</span>}{typ(k) === 'stali' && <span className="ctag m">stały</span>}{typ(k) === 'nowi' && <span className="ctag">nowy</span>}{typ(k) === 'dawno' && <span className="ctag w">dawno nie był</span>}</div></div>
          <div className="end"><b>{k.zlecenia}</b><small>{k.zlecenia === 1 ? 'zlecenie' : 'zleceń'}</small>{k.obrot > 0 && <small>{zl(k.obrot, false)}</small>}</div>
        </button>)}</div>}
    </div>
    {sel && <>
      <div className="backdrop hide-l" onClick={() => go('klienci')} />
      <aside className="side"><button className="close" aria-label="Zamknij" onClick={() => go('klienci')}>×</button>
        {!karta ? <span className="sk" style={{ height: 160 }} /> : edit?.id === karta.id
          ? <FormKlienta v={edit} set={setEdit} onSave={async () => { if (await act('kl-zap', 'klient-zapisz', edit, { ok: 'Zapisane' })) { setEdit(null); setKarta(await api('klient-karta', { id: karta.id })); } }} />
          : <>
            <h2>{karta.name}{karta.firma && <> <span className="ctag">firma</span></>}</h2>
            <div className="kv mt6">{karta.phone && <a href={`tel:${karta.phone}`}>📞 <b>{karta.phone}</b></a>}{karta.email && <span>✉️ {karta.email}</span>}{karta.address && <span>📍 {karta.address}</span>}</div>
            {karta.note && <p className="pre">{karta.note}</p>}
            <div className="row mt8"><button className="btn sm" onClick={() => setEdit({ id: karta.id, name: karta.name, phone: karta.phone, email: karta.email, address: karta.address, note: karta.note, firma: karta.firma })}>Edytuj</button>
              <Btn k="kl-of" cls="sm pri" onClick={async () => { const r = await act('kl-of', 'oferta-nowa', { client_id: karta.id }, { ok: 'Nowy szkic oferty' }); if (r?.id) go('oferty', r.id); }}>+ Oferta dla klienta</Btn></div>
            <div className="sec"><h3>Zlecenia</h3>{!karta.zlecenia.length ? <p className="meta">Brak</p> : <ul className="hist">{karta.zlecenia.map((z: any) =>
              <li key={z.id}><b>nr {z.nr}</b> {z.title}<span className="meta">{dataPl(z.created_at)}</span><span className={'pill st-' + z.stage}>{ETAP_PL[z.stage]}</span></li>)}</ul>}</div>
            <div className="sec"><h3>Oferty</h3>{!karta.oferty.length ? <p className="meta">Brak</p> : <ul className="hist">{karta.oferty.map((o: any) =>
              <li key={o.id}><button className="lnk" onClick={() => go('oferty', o.id)}>Oferta {o.nr ?? 'szkic'}</button><span className="meta">{dataPl(o.created_at)} · {zl(o.brutto, false)}</span><span className={'pill os-' + o.status}>{STATUS_OFERTY[o.status]}</span></li>)}</ul>}</div>
            <p className="meta mt12">W bazie od {dataPl(karta.created_at)} ({karta.created_by})</p>
          </>}
      </aside>
    </>}
  </div>;
}

function FormKlienta({ v, set, onSave }: { v: any; set: (v: any) => void; onSave: () => void }) {
  return <div className="card pad mb10">
    <h3 className="mt0">{v.id ? 'Edycja klienta' : 'Nowy klient'}</h3>
    <div className="g2"><div><label className="f">Imię i nazwisko / firma</label><input className="in" value={v.name} onChange={e => set({ ...v, name: e.target.value })} /></div>
      <div><label className="f">Telefon</label><input className="in" inputMode="tel" value={v.phone} onChange={e => set({ ...v, phone: e.target.value })} /></div></div>
    <div className="g2"><div><label className="f">E-mail</label><input className="in" value={v.email} onChange={e => set({ ...v, email: e.target.value })} /></div>
      <div><label className="f">Adres</label><input className="in" value={v.address} onChange={e => set({ ...v, address: e.target.value })} /></div></div>
    <OsobaFirma v={!!v.firma} set={firma => set({ ...v, firma })} />
    <label className="f">Notatka</label><textarea className="in" style={{ minHeight: 60 }} value={v.note} onChange={e => set({ ...v, note: e.target.value })} />
    <div className="row mt8"><Btn k="kl-zap" cls="pri" onClick={onSave}>Zapisz</Btn><button className="btn" onClick={() => set(null)}>Anuluj</button></div>
  </div>;
}

// ======================= CENNIK =======================
/** Gotowe cenniki: pliki w lib/cenniki, wgrywa lib/cennik.ts wgrajCennikDostawcy. */
const DOSTAWCY = [
  { plik: 'rolety-zewnetrzne', supplier: 'Cennik własny', name: 'Rolety zewnętrzne 2026' },
  { plik: 'kallipso-moskitiery', supplier: 'Kallipso', name: 'Moskitiery 2026' },
  { plik: 'kallipso-zaluzje', supplier: 'Kallipso', name: 'Żaluzje poziome 2026' },
];
export function CennikTab({ d }: { d: Data }) {
  const { act } = useP();
  const k = d.cennik;
  const [prodId, setProdId] = useState<string | null>(k.products[0]?.id ?? null);
  const doWgrania = DOSTAWCY.filter(x => !k.lists.some(l => l.supplier === x.supplier && l.name === x.name));
  const wgraj = d.owner && doWgrania.length > 0 && <div className="row mt12">{doWgrania.map(x => <Btn key={x.plik} k={'dost' + x.plik} onClick={() => act('dost' + x.plik, 'cennik-dostawcy', { plik: x.plik }, { ok: `Wgrany cennik ${x.supplier}: ${x.name}` })}>Wgraj {x.supplier}: {x.name}</Btn>)}</div>;
  if (!k.lists.length) return <div className="main"><div className="card pad">
    <div className="empty"><b>Nie ma jeszcze cennika</b>Na start wgraj przykładowy cennik (wymyślony dostawca: rolety, dzień-noc, plisy, żaluzje, moskitiery). Wycena i bot od razu zaczną liczyć ceny.
      <div className="row mt12" style={{ justifyContent: 'center' }}>{d.owner ? <Btn k="przyklad" cls="pri" onClick={() => act('przyklad', 'cennik-przyklad', {}, { ok: 'Przykładowy cennik wgrany' })}>Wgraj przykładowy cennik</Btn> : <span className="meta">Cennik wgrywa właściciel.</span>}</div>
      {wgraj && <><p className="meta mt12">Albo od razu prawdziwe cenniki:</p>{wgraj}</>}</div>
  </div></div>;
  const prod = k.products.find(p => p.id === prodId) ?? null;
  return <div className="main">
    {k.lists.map(l => <div key={l.id} className="card pad mb10">
      <div className="row between"><div><b className="big">{l.supplier}</b> <span className="meta">· {l.name}</span>{l.source === 'przyklad' && <span className="pill tg">przykład</span>}{!l.active && <span className="pill os-anulowana">nieaktywny</span>}</div>
        <span className="row nowrap"><span className="meta">{l.produkty} produktów{l.valid_from ? ` · od ${dataPl(l.valid_from)}` : ''}</span>
          {d.owner && <Btn k={'akt' + l.id} cls="xs" onClick={() => act('akt' + l.id, 'cennik-ustaw', { id: l.id, active: !l.active }, { ok: l.active ? 'Cennik wyłączony' : 'Cennik włączony' })}>{l.active ? 'Wyłącz' : 'Włącz'}</Btn>}</span></div>
      <div className="row mt8">
        <Procent label="Narzut na cenę katalogową" v={l.narzut_pct} disabled={!d.owner} onSave={v => act('nz' + l.id, 'cennik-ustaw', { id: l.id, narzut_pct: v }, { ok: 'Narzut zapisany' })} help="Cena dla klienta = katalogowa + narzut" />
        {l.ceny_sprzedazy ? <Procent label="Montaż (% ceny z napędem)" v={l.montaz_pct ?? 0} disabled={!d.owner} onSave={v => act('mp' + l.id, 'cennik-ustaw', { id: l.id, montaz_pct: v }, { ok: 'Montaż zapisany' })} help="Doliczany zawsze, bez pytania. 0 = montaż za sztukę z usług firmy." /> : <>
        <Procent label="Nasz rabat u dostawcy" v={l.rabat_pct} disabled={!d.owner} onSave={v => act('rb' + l.id, 'cennik-ustaw', { id: l.id, rabat_pct: v }, { ok: 'Rabat zapisany' })} help="Tylko do liczenia marży" />
        <Procent label="VAT w cenach cennika" v={l.ceny_z_vat ?? 0} disabled={!d.owner} onSave={v => act('vz' + l.id, 'cennik-ustaw', { id: l.id, ceny_z_vat: v }, { ok: 'Zapisane' })} help="Ile VAT jest już w cenach dostawcy. 0 = ceny netto. Przed wyceną odejmujemy ten VAT." />
        <label className="pct" title="Gdy zaznaczone, oferta nie dolicza montażu osobno do produktów z tego cennika"><span>Montaż wliczony w narzut</span><input type="checkbox" checked={l.montaz_w_cenie} disabled={!d.owner} onChange={e => act('mc' + l.id, 'cennik-ustaw', { id: l.id, montaz_w_cenie: e.target.checked }, { ok: 'Zapisane' })} /></label>
        <label className="pct" title="Klient płaci cenę brutto z cennika + narzut, np. 123 zł + 30% = 159,90 zł, przy każdej stawce VAT na ofercie"><span>Narzut od ceny brutto</span><input type="checkbox" checked={l.klient_brutto} disabled={!d.owner} onChange={e => act('kb' + l.id, 'cennik-ustaw', { id: l.id, klient_brutto: e.target.checked }, { ok: 'Zapisane' })} /></label></>}
        {([['vat_osoba', 'VAT: osoba prywatna'], ['vat_firma', 'VAT: firma']] as const).map(([pole, etykieta]) => <label key={pole} className="pct" title="Stawka VAT na ofercie dla produktów z tego cennika. „Z oferty” = wybierana ręcznie na ofercie."><span>{etykieta}</span>
          <select className="in auto" style={{ width: 110, minWidth: 0 }} value={l[pole] ?? ''} disabled={!d.owner} onChange={e => act(pole + l.id, 'cennik-ustaw', { id: l.id, [pole]: e.target.value }, { ok: 'VAT zapisany' })}>
            <option value="">z oferty</option>{[0, 5, 8, 23].map(x => <option key={x} value={x}>{x}%</option>)}</select></label>)}
      </div>
    </div>)}
    {wgraj && <div className="card pad mb10"><b>Gotowe cenniki</b> <span className="meta">do wgrania</span>{wgraj}</div>}
    <div className="grid2c">
      <div className="card pad">
        <h3 className="mt0">Produkty</h3>
        <div className="plista">{k.lists.map(l => <div key={l.id}>
          {k.lists.length > 1 && <small className="meta"><b>{l.supplier}: {l.name}</b>{l.active ? '' : ' (wyłączony)'}</small>}
          <ul className="plist">{k.products.filter(p => p.price_list_id === l.id).map(p => <li key={p.id}><button className="prow" aria-current={p.id === prodId} onClick={() => setProdId(p.id)}>
          <b>{p.name}</b><small>{p.code} · {p.category} · {p.tryb === 'm2' ? 'cena za m²' : p.tryb === 'szt' ? 'cena za sztukę' : 'tabela szer. × wys.'}{p.reczne ? ` · ✏️ ${p.reczne} ręcznie` : ''}{p.niepewne ? ` · ⚠️ ${p.niepewne} do sprawdzenia` : ''}</small></button></li>)}</ul></div>)}</div>
        <h3 className="sec">Usługi firmy</h3>
        {k.extras.filter(e => e.usluga).map(e => <Kwota key={e.id} label={e.name} v={e.wartosc_reczna ?? e.wartosc} disabled={!d.owner} onSave={v => act('ex' + e.id, 'cennik-dodatek', { id: e.id, wartosc: v }, { ok: 'Zapisane' })} />)}
      </div>
      <div className="card pad">{prod ? <Siatka key={prod.id} p={prod} k={k} owner={d.owner} /> : <p className="meta">Wybierz produkt.</p>}</div>
    </div>
  </div>;
}

function Procent({ label, v, onSave, disabled, help }: { label: string; v: number; onSave: (v: string) => void; disabled?: boolean; help?: string }) {
  const [x, setX] = useState(String(v));
  useEffect(() => setX(String(v)), [v]);
  return <label className="pct" title={help}><span>{label}</span><span className="row nowrap"><input className="in short" value={x} disabled={disabled} inputMode="decimal" onChange={e => setX(e.target.value)} onBlur={() => x !== String(v) && onSave(x)} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />%</span></label>;
}
function Kwota({ label, v, onSave, disabled, jed = 'zł' }: { label: string; v: number | null; onSave: (v: string) => void; disabled?: boolean; jed?: string }) {
  const [x, setX] = useState(v == null ? '' : String(v));
  useEffect(() => setX(v == null ? '' : String(v)), [v]);
  return <label className="pct"><span>{label}</span><span className="row nowrap"><input className="in short" value={x} disabled={disabled} inputMode="decimal" onChange={e => setX(e.target.value)} onBlur={() => x !== (v == null ? '' : String(v)) && onSave(x)} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />{jed}</span></label>;
}

function Siatka({ p, k, owner }: { p: Cennik['products'][number]; k: Cennik; owner: boolean }) {
  const { act } = useP();
  const [cells, setCells] = useState<{ id: string; grupa: string; szer_do: number; wys_do: number; cena: number | null; cena_reczna: number | null; pewnosc: string | null }[] | null>(null);
  const [grupa, setGrupa] = useState<string | null>(null);
  const [ed, setEd] = useState<{ id: string; v: string } | null>(null);
  const load = () => api('cennik-siatka', { product_id: p.id }).then(c => { setCells(c); setGrupa(g => g ?? c[0]?.grupa ?? ''); });
  useEffect(() => { load(); }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lista = k.lists.find(l => l.id === p.price_list_id);
  const grupy = useMemo(() => [...new Set((cells ?? []).map(c => c.grupa))], [cells]);
  const tk = k.fabrics.filter(f => f.price_list_id === p.price_list_id && (!f.products.length || f.products.includes(p.code)));
  const dod = k.extras.filter(e => !e.usluga && (e.product_id === p.id || (!e.product_id && e.price_list_id === p.price_list_id)));
  const zapisz = async (id: string, v: string | null) => { setEd(null); if (await act('c' + id, 'cennik-cena', { id, cena: v }, { ok: v == null ? 'Przywrócono cenę z cennika' : 'Cena poprawiona ręcznie' })) load(); };
  if (!cells) return <span className="sk" style={{ height: 200 }} />;
  const cg = cells.filter(c => c.grupa === grupa);
  const sz = [...new Set(cg.map(c => c.szer_do))].sort((a, b) => a - b), wy = [...new Set(cg.map(c => c.wys_do))].sort((a, b) => a - b);
  const Cell = ({ c }: { c?: typeof cells[number] }) => !c ? <td>—</td> : ed?.id === c.id
    ? <td><input className="in cellin" autoFocus value={ed.v} onChange={e => setEd({ id: c.id, v: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') zapisz(c.id, ed.v || null); if (e.key === 'Escape') setEd(null); }} onBlur={() => zapisz(c.id, ed.v || null)} /></td>
    : <td className={'r cell' + (c.cena_reczna != null ? ' man' : '') + (c.pewnosc === 'niepewne' ? ' unsure' : c.pewnosc === 'bez_gwarancji' ? ' bezgw' : '')} title={c.cena_reczna != null ? `Ręcznie (w cenniku: ${zl(c.cena)}). Kliknij, wyczyść i Enter, żeby wrócić.` : c.pewnosc === 'niepewne' ? 'Wygląda na błąd druku w cenniku. Sprawdź u dostawcy i popraw.' : c.pewnosc === 'bez_gwarancji' ? 'Ponad limit gwarancji producenta' : 'Kliknij, żeby poprawić ręcznie'}
      onClick={() => setEd({ id: c.id, v: c.cena_reczna != null ? String(c.cena_reczna) : '' })}>{zl(c.cena_reczna ?? c.cena, false).replace(' zł', '')}</td>;
  return <>
    <div className="row between"><h3 className="mt0">{p.name}</h3><span className="meta">{p.code}{p.min_w ? ` · ${p.min_w}–${p.max_w} × ${p.min_h}–${p.max_h} cm` : ''}</span></div>
    {p.notes && <p className="meta">{p.notes}</p>}
    {p.tryb !== 'szt' && (grupy.length > 1 || grupy[0]) ? <div className="filters chips mt8">{grupy.map(g => <button key={g} className="chip" aria-pressed={g === grupa} onClick={() => setGrupa(g)}>Grupa {g}</button>)}</div> : null}
    {p.tryb === 'szt' ? <table className="mt8"><tbody>{cells.map(c => <tr key={c.id}><td>{tk.find(t => t.grupa === c.grupa)?.name ?? c.grupa}</td><Cell c={c} /></tr>)}</tbody></table> : p.tryb === 'm2' ? <table className="mt8"><tbody>{cg.map(c => <tr key={c.id}><td>Cena za m² (min. {p.min_m2 ?? 0} m²)</td><Cell c={c} /></tr>)}</tbody></table> :
      <div className="scroll mt8"><table className="grid"><thead><tr><th>wys. \ szer.</th>{sz.map(s => <th key={s} className="r">do {s}</th>)}</tr></thead>
        <tbody>{wy.map(h => <tr key={h}><th>do {h}</th>{sz.map(s => <Cell key={s} c={cg.find(c => c.szer_do === s && c.wys_do === h)} />)}</tr>)}</tbody></table></div>}
    <p className="meta mt8">{lista?.ceny_sprzedazy ? 'Końcowe ceny dla klienta, brutto' : 'Ceny katalogowe'} {lista?.ceny_sprzedazy ? '' : lista?.ceny_z_vat ? `z VAT ${lista.ceny_z_vat}%` : 'netto'} w zł. Kliknij komórkę, żeby poprawić cenę ręcznie (zostanie przy kolejnych wersjach cennika). <span className="man-l">Pogrubione</span> = poprawione ręcznie.{cells.some(c => c.pewnosc === 'niepewne') && ' Żółte = wygląda na błąd druku, sprawdź u dostawcy.'}{cells.some(c => c.pewnosc === 'bez_gwarancji') && ' Szare = ponad limit gwarancji producenta.'}</p>
    {tk.length > 0 && p.tryb !== 'szt' && <><h3 className="sec">Tkaniny i kolory</h3><div className="chips">{tk.filter(t => !grupa || t.grupa === grupa).map(t => <span key={t.code} className="ctag">{t.name} <b>{t.code}</b></span>)}</div></>}
    {dod.length > 0 && <><h3 className="sec">Dodatki</h3>{dod.map(e => e.progi ? <p key={e.id} className="meta"><b>{e.name}</b>: {e.progi.map(([s, v]) => `do ${String(s).replace('.', ',')} cm ${v} zł`).join(', ')}</p> : <Kwota key={e.id} label={e.name} jed={e.rodzaj === 'procent' ? '%' : e.rodzaj === 'za_m2' ? 'zł/m²' : e.rodzaj === 'za_mb' ? 'zł/mb' : 'zł/szt.'} v={e.wartosc_reczna ?? e.wartosc} disabled={!owner}
      onSave={v => act('ex' + e.id, 'cennik-dodatek', { id: e.id, wartosc: v }, { ok: 'Zapisane' })} />)}</>}
  </>;
}
