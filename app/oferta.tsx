'use client';
// Oferta: strona w obrębie zlecenia (#oferty/<id>). Na górze kwota, niżej okna jako zdania, na końcu jeden przycisk.
// Każda poprawka zapisuje się osobno („Gotowe”) i od razu przelicza cenę, więc nie ma osobnego „Zapisz” dla całej oferty.
import { useEffect, useState } from 'react';
import { OdpowiedzKlienta, Zwin } from './dzis.tsx';
import { Galeria } from './galeria.tsx';
import { Ikona } from './ikony.tsx';
import { WyslijOferte } from './wyslij.tsx';
import { ZadaniaKarty } from './zadania.tsx';
import { Btn, UsunNaStale, PoleLiczba, api, nrOferty, temu, useP, zl, type Data, type Klient, type Oferta, type Pozycja, type WynikPoz, type Wyliczenie } from './ui.tsx';
import { brutto, inneDodatki, montazWCenie, opisGwarancji, opisM2, opisM2Pozycji, opisRabatu, stawkiVat, Z_SUM_SZEF } from '../lib/wycena.ts';
import { dniTemu } from '../lib/dzis.ts';

/** Kwota bez „,00”, a z groszami tylko wtedy, gdy są. */
const cena = (n: number | null | undefined) => zl(n, n != null && !Number.isInteger(n));
const duza = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t;

export function Oferty({ d }: { d: Data }) {
  const { go, sel } = useP();
  useEffect(() => { if (!sel) go('zlecenia'); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const o = d.oferty.find(x => x.id === sel) ?? null;
  const z = o?.order_id ? d.zlecenia.find(x => x.id === o.order_id) : null;
  return <main className="of-main">
    <button type="button" className="dz-lnk tylko-komp of-wstecz" onClick={() => o?.order_id ? go('zlecenia', o.order_id) : go('dzis')}><Ikona n="wroc" s={20} />{z ? z.client_name || `Zlecenie nr ${z.nr}` : o?.order_id ? 'Zlecenie' : 'Dziś'}</button>
    {!o ? <p className="card dz-pusto"><b>Nie ma tej oferty.</b> Mogła zostać zamknięta dawno temu.</p> : <Strona key={o.id} o={o} d={d} />}
  </main>;
}

const PUSTA: Pozycja = { pomieszczenie: null, produkt: null, tkanina: null, szer_cm: null, wys_cm: null, ilosc: 1, dodatki: [], uwagi: null, cena_reczna: null };
type Zmiana = Partial<Pick<Oferta, 'klient' | 'pozycje' | 'montaz' | 'rabat_pct' | 'rabat_zl' | 'vat_pct' | 'vat_reczny' | 'wazna_dni' | 'uwagi'>>;

/** Wiersz oferty: nazwa, wartość i „Popraw”; po kliknięciu pod spodem otwiera się formularz. */
function Wiersz({ tytul, opis, wartosc, akcja, otwarty, onOtworz, uwaga, children }: { tytul: React.ReactNode; opis?: React.ReactNode; wartosc?: React.ReactNode; akcja?: string; otwarty: boolean; onOtworz?: () => void; uwaga?: boolean; children?: React.ReactNode }) {
  return <li className="of-w"><div className="of-w-g">
    <div className="tresc"><b>{tytul}</b>{opis && <p>{opis}</p>}</div>
    <div className="wart">{wartosc && <b className={uwaga ? 'dz-uwaga' : ''}>{wartosc}</b>}{onOtworz && akcja && !otwarty && <button type="button" className="dz-lnk" onClick={onOtworz}>{akcja}</button>}</div>
  </div>{otwarty && children}</li>;
}

/** Formularz jednej poprawki: „Gotowe” zapisuje i przelicza, „Anuluj” zostawia jak było. */
function Formularz<T>({ start, k, zapisz, zamknij, dodatkowo, children }: { start: T; k: string; zapisz: (v: T) => Promise<unknown>; zamknij: () => void; dodatkowo?: React.ReactNode; children: (v: T, set: (p: Partial<T>) => void) => React.ReactNode }) {
  const { niezapisane } = useP();
  const [v, setV] = useState(start);
  useEffect(() => () => { niezapisane.current = false; }, [niezapisane]);
  const ok = async () => { if (await zapisz(v)) zamknij(); };
  return <form className="of-form" onSubmit={e => { e.preventDefault(); ok(); }}>
    {children(v, p => { niezapisane.current = true; setV(x => ({ ...x, ...p })); })}
    <div className="dz-para"><Btn k={k} cls="duzy pri" onClick={ok}>Gotowe</Btn><button type="button" className="btn duzy" onClick={zamknij}>Anuluj</button></div>
    {dodatkowo}
  </form>;
}

function Strona({ o, d }: { o: Oferta; d: Data }) {
  const { act, ask, go } = useP();
  const w: Wyliczenie | undefined = o.wyliczenie, k = d.cennik, kz = 'zapisz' + o.id;
  const edyt = ['szkic', 'gotowa'].includes(o.status);
  const bezKlienta = !o.klient.imie_nazwisko && !o.klient.telefon;
  // pusta oferta od razu pyta o to, czego brakuje: najpierw klient, potem pierwsze okno
  const [otw, setOtw] = useState<string | null>(!edyt ? null : bezKlienta ? 'klient' : !o.pozycje.length ? 'nowe' : null);
  const [wyslij, setWyslij] = useState(false);
  const [odp, setOdp] = useState(false);
  const zamknij = () => setOtw(null);
  const zapisz = (p: Zmiana) => act(kz, 'oferta-zapisz', { id: o.id, ...p }, { ok: 'Zapisane' });
  const wiersz = (id: string, akcja: string) => ({ otwarty: otw === id, ...(edyt && !otw ? { onOtworz: () => setOtw(id), akcja } : {}) });

  // wyłączone cenniki nie liczą cen, więc nie proponujemy ich produktów
  const listy = k.lists.filter(l => l.active), produkty = k.products.filter(p => listy.some(l => l.id === p.price_list_id));
  const cennikPoz = (p: Pozycja) => listy.find(l => produkty.some(x => x.price_list_id === l.id && x.code.toLowerCase() === (p.produkt ?? '').toLowerCase()));
  // montaż liczony procentem albo wliczony w cenę jest zawsze: wtedy nie ma czego wybierać
  const procentowe = o.pozycje.filter(p => { const l = cennikPoz(p); return !!l?.montaz_pct && !l.montaz_w_cenie; });
  const wyborMontazu = !procentowe.length || procentowe.length < o.pozycje.length;
  // stawka z oferty dotyczy tylko pozycji, których cennik nie ma własnych stawek VAT
  const maStawke = (p: Pozycja) => { const l = cennikPoz(p); return !!l && (o.klient.firma ? l.vat_firma : l.vat_osoba) != null; };
  const vatOferty = !o.pozycje.length || o.pozycje.some(p => !maStawke(p)), vatCennika = o.pozycje.some(maStawke);

  const stawki = w ? stawkiVat(w, o.vat_pct).map(s => `${s.stawka}%`).join(' i ') : '';
  const jestMontaz = !!w?.montaz || !!w?.montaz_w_cenie;
  const maCene = !!w?.brutto && o.pozycje.length > 0;
  const braki = w?.braki ?? [], blokuje = braki.filter(b => !/montażem/.test(b));
  const mozna = o.pozycje.length > 0 && (!!w?.kompletna || !blokuje.length);
  const doZmiany = ['wyslana', 'przyjeta', 'odrzucona'].includes(o.status);
  const przypomnienie = d.tasks.find(t => t.auto_key === `oferta-bez-odp:${o.id}` && !t.done_at)?.id;

  const wyslijKlientowi = async () => {
    if (o.status === 'szkic' && !(await act('zatw' + o.id, 'oferta-zatwierdz', { id: o.id }))) return;
    setWyslij(true);
  };
  const korekta = async () => { const r = await act('kor' + o.id, 'oferta-korekta', { id: o.id }, { ok: 'Popraw i wyślij nową wersję' }); if (r?.id) go('oferty', r.id); };
  const STAN: Record<Oferta['status'], string> = {
    szkic: '', gotowa: 'Gotowa, jeszcze niewysłana', wyslana: `Wysłana ${dniTemu(o.status_at)}, czekamy na odpowiedź`, przyjeta: `Klient przyjął ofertę ${dniTemu(o.status_at)}`,
    odrzucona: `Klient zrezygnował ${dniTemu(o.status_at)}`, anulowana: 'Ta oferta już nie obowiązuje' };

  return <div className="of-uklad">
    <div className="of-tresc">
      {o.status === 'szkic' && o.pytanie && <div className="podpowiedz"><Ikona n="czat" s={24} /><p><b>Bot czeka na odpowiedź</b>{o.pytanie}</p></div>}

      <section className="dz-blok"><h2>Dla kogo</h2><ul className="card dz-lista">
        <Wiersz tytul={o.klient.imie_nazwisko || o.klient.telefon || 'Nie wpisano klienta'} opis={[o.klient.imie_nazwisko && o.klient.telefon, o.klient.adres, o.klient.firma && 'firma'].filter(Boolean).join(' · ')} {...wiersz('klient', bezKlienta ? 'Wpisz' : 'Popraw')}>
          <Formularz<Klient> start={o.klient} k={kz} zapisz={klient => zapisz({ klient })} zamknij={() => setOtw(edyt && !o.pozycje.length ? 'nowe' : null)}>{(v, set) => <WyborKlienta k={v} onChange={set} />}</Formularz>
        </Wiersz></ul></section>

      {(o.pozycje.length > 0 || otw !== 'klient') && <section className="dz-blok"><h2>Co jest w ofercie</h2>
        {w?.z_sum && <p className="of-ostrz">{Z_SUM_SZEF}</p>}
        <ul className="card dz-lista">
          {o.pozycje.map((p, i) => { const r = w?.pozycje?.[i]; return <Wiersz key={i} tytul={tytulOkna(p, r)} opis={<OpisOkna p={p} r={r} />} uwaga={r?.razem == null} wartosc={r?.razem != null ? cena(brutto(r, o.vat_pct)) : 'Brak ceny'} {...wiersz('okno' + i, 'Popraw')}>
            <FormularzOkna d={d} p={p} r={r} k={kz} zamknij={zamknij} zapisz={n => zapisz({ pozycje: o.pozycje.map((x, j) => j === i ? n : x) })}
              usun={() => ask({ title: `Usunąć z oferty: ${tytulOkna(p, r)}?`, yes: 'Usuń', no: 'Zostaw', bad: true, onYes: async () => { if (await zapisz({ pozycje: o.pozycje.filter((_, j) => j !== i) })) zamknij(); } })} />
          </Wiersz>; })}
          {edyt && (otw === 'nowe' ? <li className="of-w"><b className="of-nowe">Nowe okno</b><FormularzOkna d={d} p={PUSTA} k={kz} zamknij={zamknij} zapisz={n => zapisz({ pozycje: [...o.pozycje, n] })} /></li>
            : !otw && <li className="of-w"><button type="button" className="dz-lnk of-dodaj" onClick={() => setOtw('nowe')}><Ikona n="plus" s={20} />Dodaj okno</button></li>)}
          {!edyt && !o.pozycje.length && <li className="dz-pusto">Oferta jest pusta.</li>}
        </ul></section>}

      {o.pozycje.length > 0 && <section className="dz-blok"><h2>Warunki</h2><ul className="card dz-lista">
        <Wiersz tytul={w?.montaz ? `Montaż, ${w.montaz.ilosc} szt.${w.montaz.pct?.length === 1 ? ` (${w.montaz.pct[0]}% ceny)` : ''}` : 'Montaż'} opis={w?.montaz ? montazWCenie(w) : null}
          uwaga={o.montaz == null && !jestMontaz} wartosc={w?.montaz ? cena(brutto(w.montaz, o.vat_pct)) : w?.montaz_w_cenie ? 'w cenie' : o.montaz === false ? 'bez montażu' : o.montaz ? '' : 'Nie wybrano'}
          {...(wyborMontazu ? wiersz('montaz', o.montaz == null && !jestMontaz ? 'Wybierz' : 'Popraw') : { otwarty: false })}>
          <div className="of-form"><div className="dz-para">{([[true, 'Z montażem'], [false, 'Bez montażu']] as const).map(([v, l]) => <Btn key={l} k={kz} cls={'duzy' + (o.montaz === v ? ' ton' : '')} onClick={async () => { if (await zapisz({ montaz: v })) zamknij(); }}>{l}</Btn>)}</div>
            {procentowe.length > 0 && <p className="meta">Montaż rolet zewnętrznych jest doliczany zawsze. Wybór dotyczy pozostałych okien.</p>}
            <button type="button" className="dz-lnk" onClick={zamknij}>Zostaw, jak jest</button></div>
        </Wiersz>
        <Wiersz tytul={opisRabatu(o) ?? 'Rabat'} wartosc={opisRabatu(o) && w ? `−${cena(w.rabat_brutto ?? w.rabat)}` : edyt ? '' : 'bez rabatu'} {...wiersz('rabat', opisRabatu(o) ? 'Popraw' : 'Dodaj rabat')}>
          <Formularz start={{ rabat_pct: o.rabat_pct, rabat_zl: o.rabat_zl }} k={kz} zapisz={zapisz} zamknij={zamknij}>{(v, set) => <div className="g2">
            <label className="fld">Rabat w procentach<PoleLiczba placeholder="np. 5" value={v.rabat_pct || null} onChange={n => set({ rabat_pct: n ?? 0 })} /></label>
            <label className="fld">albo kwota w zł<PoleLiczba placeholder="np. 100" value={v.rabat_zl || null} onChange={n => set({ rabat_zl: n ?? 0 })} /></label></div>}</Formularz>
        </Wiersz>
        <Wiersz tytul="Uwagi dla klienta" opis={o.uwagi && <span className="pre">{o.uwagi}</span>} wartosc={!o.uwagi && !edyt ? 'brak' : ''} {...wiersz('uwagi', o.uwagi ? 'Popraw' : 'Dopisz')}>
          <Formularz start={{ uwagi: o.uwagi }} k={kz} zapisz={zapisz} zamknij={zamknij}>{(v, set) => <label className="fld">Tekst będzie na ofercie<textarea className="in" rows={3} value={v.uwagi} onChange={e => set({ uwagi: e.target.value })} placeholder="np. termin realizacji 3 tygodnie" /></label>}</Formularz>
        </Wiersz>
        <Wiersz tytul="VAT i ważność" opis={`VAT ${stawki || o.vat_pct + '%'}${vatCennika && o.vat_reczny == null ? ' (dobiera się sam)' : ''}, oferta ważna ${o.wazna_dni ?? d.settings.oferta_wazna_dni} dni`} {...wiersz('vat', 'Popraw')}>
          <Formularz start={{ vat_pct: o.vat_pct, vat_reczny: o.vat_reczny, wazna_dni: o.wazna_dni }} k={kz} zapisz={zapisz} zamknij={zamknij}>{(v, set) => <>
            {vatCennika ? <label className="fld">VAT całej oferty<select className="in" value={v.vat_reczny ?? ''} onChange={e => set({ vat_reczny: e.target.value === '' ? null : Number(e.target.value) })}><option value="">Dobierz sam (najlepiej tak zostawić)</option>{[8, 23, 5, 0].map(x => <option key={x} value={x}>{x}%</option>)}</select></label> : null}
            {vatOferty && v.vat_reczny == null && <label className="fld">{vatCennika ? 'VAT pozostałych okien' : 'VAT'}<select className="in" value={v.vat_pct} onChange={e => set({ vat_pct: Number(e.target.value) })}>{![0, 8, 23].includes(v.vat_pct) && <option value={v.vat_pct}>{v.vat_pct}%</option>}<option value={8}>8% (montaż w mieszkaniu)</option><option value={23}>23%</option><option value={0}>0%</option></select></label>}
            <label className="fld">Ile dni ważna<PoleLiczba calkowita placeholder={String(d.settings.oferta_wazna_dni)} value={v.wazna_dni} onChange={n => set({ wazna_dni: n })} /></label></>}</Formularz>
        </Wiersz>
      </ul>
      {w && opisGwarancji(w) && <p className="of-gwar"><Ikona n="tarcza" s={20} />{opisGwarancji(w)}</p>}</section>}

      <div className="dz-reszta">
        {w && maCene && <Zwin tytul="Rozliczenie" zawsze dopisek="netto, VAT, marża"><div className="zl-w of-rozl">
          {opisM2(w) && <p>{opisM2(w)}</p>}
          <dl><div><dt>Netto</dt><dd>{zl(w.netto)}</dd></div>
            {stawkiVat(w, o.vat_pct).map((s, _, a) => <div key={s.stawka}><dt>VAT {s.stawka}%{a.length > 1 ? ` od ${zl(s.netto)}` : ''}</dt><dd>{zl(s.vat)}</dd></div>)}
            <div><dt><b>Razem brutto</b></dt><dd><b>{zl(w.brutto)}</b></dd></div></dl>
          {w.marza != null && <details className="of-marza"><summary>Pokaż marżę</summary><p>{zl(w.marza)}</p></details>}</div></Zwin>}
        {o.photo_ids.length > 0 && <Zwin tytul="Zdjęcia z pomiaru" n={o.photo_ids.length}><div className="zl-w"><Galeria urls={o.photo_ids.map(id => d.zdjecia[id])} /></div></Zwin>}
        {o.status !== 'szkic' && <Zwin tytul="Zadania" zawsze><div className="zl-w bez-tytulu"><ZadaniaKarty d={d} offerId={o.id} odswiez={o.updated_at} /></div></Zwin>}
        {o.rozmowa.length > 0 && <Zwin tytul="Rozmowa z botem" n={o.rozmowa.length}><div className="zl-w"><div className="chatlog">{o.rozmowa.map((r, i) => <div key={i} className={'msg ' + (r.kto === 'bot' ? 'bot' : 'me')}>
          <span>{r.rodzaj === 'glos' ? 'Głosówka: ' : r.rodzaj === 'zdjecie' ? 'Zdjęcie: ' : ''}{r.tekst}</span><small>{temu(r.at)}</small></div>)}</div></div></Zwin>}
      </div>
      {doZmiany && <Btn k={'kor' + o.id} cls="duzy tylko-tel" onClick={korekta}><Ikona n="olowek" s={20} />Zmień ofertę</Btn>}
      <p className="meta of-stopka">{[o.nr ? `Oferta nr ${nrOferty(o)}` : 'Szkic oferty', o.zlecenie_nr && `zlecenie nr ${o.zlecenie_nr}`, o.autor, `zmieniona ${temu(o.updated_at)}`].filter(Boolean).join(' · ')}</p>
      {o.status === 'szkic' ? <button type="button" className="dz-lnk of-usun" onClick={() => ask({ title: 'Usunąć ten szkic oferty?', text: 'Zlecenie zostanie, zniknie tylko ten szkic.', yes: 'Usuń szkic', no: 'Zostaw', bad: true, onYes: () => act('odrz' + o.id, 'oferta-odrzuc', { id: o.id }, { ok: 'Szkic usunięty' }).then(r => { if (r) { if (o.order_id) go('zlecenia', o.order_id); else go('dzis'); } }) })}>Usuń szkic</button>
        : o.status !== 'anulowana' && <button type="button" className="dz-lnk of-usun" onClick={() => ask({ title: `Anulować ofertę ${nrOferty(o)}?`,
          text: o.status === 'przyjeta' ? 'Oferta przestanie obowiązywać. Zlecenie wróci do etapu oferty tylko wtedy, gdy materiał nie jest jeszcze zamówiony. Jeśli chcesz coś zmienić, użyj raczej „Zmień ofertę”.' : 'Oferta przestanie obowiązywać i zostanie w historii zlecenia.',
          yes: 'Anuluj ofertę', no: 'Zostaw', bad: true, onYes: () => act('anul' + o.id, 'oferta-status', { id: o.id, status: 'anulowana' }, { ok: 'Oferta anulowana' }) })}>Anuluj ofertę</button>}
      {d.owner && ['anulowana', 'odrzucona'].includes(o.status) && <UsunNaStale rodzaj="oferta" id={o.id} tytul={o.nr ? `Usunąć ofertę nr ${nrOferty(o)}?` : 'Usunąć ten szkic na stałe?'} napis="Usuń ofertę na stałe" ok="Oferta usunięta" poUsunieciu={() => { if (o.order_id) go('zlecenia', o.order_id); else go('dzis'); }} />}
    </div>

    <aside className="of-bok">
      <div className="of-kwota">
        <p>Oferta dla: {o.klient.imie_nazwisko || o.klient.telefon || 'nowy klient'}</p>
        <strong className={maCene ? '' : 'brak'}>{maCene ? cena(w!.brutto) : 'Jeszcze bez ceny'}</strong>
        {maCene && <p>{w!.do_uzupelnienia > 0 ? <span className="dz-uwaga">Kwota niepełna, brakuje cen: {w!.do_uzupelnienia}</span> : `${jestMontaz ? 'Razem z montażem i' : o.montaz === false ? 'Bez montażu, z' : 'Razem z'} VAT ${stawki}`}{o.klient.firma && w!.do_uzupelnienia === 0 ? `, netto ${cena(w!.netto)}` : ''}</p>}
        {STAN[o.status] && <p className={'of-stan ' + o.status}>{STAN[o.status]}</p>}
        {edyt && !otw && braki.length > 0 && <div className="of-ostrz"><b>Zanim wyślesz, uzupełnij:</b><ul>{braki.map(b => <li key={b}>{brakPoLudzku(b)}</li>)}</ul></div>}
      </div>
      <div className={'of-akcje' + (otw ? ' czeka' : '')}>
        {edyt && <Btn k={'zatw' + o.id} cls="duzy pri" disabled={!mozna || !!otw} onClick={wyslijKlientowi}>{o.status === 'szkic' ? 'Zgadza się, wyślij klientowi' : 'Wyślij klientowi'}</Btn>}
        {edyt && otw && mozna && <p className="meta">Najpierw dokończ poprawkę: „Gotowe” albo „Anuluj”.</p>}
        {o.status === 'wyslana' && <button type="button" className="btn duzy pri" aria-expanded={odp} onClick={() => setOdp(!odp)}>Klient odpowiedział</button>}
        {odp && ['gotowa', 'wyslana'].includes(o.status) && <OdpowiedzKlienta o={o} kto={o.klient.imie_nazwisko || 'Klient'} zadanie={przypomnienie} onDone={() => setOdp(false)} />}
        <div className="dz-para">
          {o.pozycje.length > 0 && <a className="btn duzy" href={`/api/oferta/${o.id}/pdf`} target="_blank" rel="noreferrer"><Ikona n="plik" s={20} />Zobacz PDF</a>}
          {['wyslana', 'przyjeta'].includes(o.status) && <button type="button" className="btn duzy" onClick={() => setWyslij(true)}>Wyślij ponownie</button>}
          {o.status === 'gotowa' && !otw && <button type="button" className="btn duzy" aria-expanded={odp} onClick={() => setOdp(!odp)}>Jest odpowiedź</button>}
        </div>
        {doZmiany && <Btn k={'kor' + o.id} cls="duzy tylko-komp" onClick={korekta}><Ikona n="olowek" s={20} />Zmień ofertę</Btn>}
      </div>
    </aside>
    {wyslij && o.nr && <WyslijOferte o={o} zamknij={() => setWyslij(false)} />}
  </div>;
}

/** „Pozycja 3 (Kuchnia): jakie wymiary?” → „Kuchnia: jakie wymiary?” (teksty są wspólne z botem) */
const brakPoLudzku = (b: string) => b === 'Co wyceniamy? Podaj produkt, wymiary i ilość.' ? 'Dodaj pierwsze okno.' : b.replace(/^Pozycja \d+ \(([^)]*)\)/, '$1').replace(/^Pozycja (\d+)/, 'Okno $1');

/** „Salon: 2 × Roleta dzień-noc w kasecie” */
function tytulOkna(p: Pozycja, r?: WynikPoz) {
  const pom = p.pomieszczenie?.trim(), nazwa = (r?.nazwa ?? p.produkt ?? 'produkt do wybrania').replace(pom ? ` (${pom})` : '\0', '');
  return `${pom ? duza(pom) + ': ' : ''}${r?.ile ?? `${p.ilosc ?? 1} ×`} ${nazwa}`;
}
function OpisOkna({ p, r }: { p: Pozycja; r?: WynikPoz }) {
  if (!r) return p.uwagi;
  const dod = inneDodatki(r).map(x => x.name.toLowerCase());
  return <>{duza([r.opis.includes(',') ? r.opis.replace(/^[^,]+, ?/, '') : '', ...(r.napedy ?? []).map(n => n.name.toLowerCase()), ...dod].filter(Boolean).join(', '))}
    {r.razem == null && r.braki[0] && <span className="dz-uwaga"> {duza(brakPoLudzku(r.braki[0]).replace(/^[^:]+: /, ''))}</span>}
    {r.uwagi.map(u => <span key={u} className="dz-uwaga of-linia">{u}</span>)}
    {p.uwagi && <span className="of-linia">Notatka: {p.uwagi}</span>}</>;
}

/** Jedno okno: co, z czego, jaki wymiar, ile sztuk. Własna cena jest schowana, bo prawie zawsze liczy cennik. */
function FormularzOkna({ d, p, r, k, zapisz, zamknij, usun }: { d: Data; p: Pozycja; r?: WynikPoz; k: string; zapisz: (p: Pozycja) => Promise<unknown>; zamknij: () => void; usun?: () => void }) {
  const [wlasna, setWlasna] = useState(p.cena_reczna != null || p.cena_brutto != null);
  const listy = d.cennik.lists.filter(l => l.active), produkty = d.cennik.products.filter(x => listy.some(l => l.id === x.price_list_id));
  if (!produkty.length) return <div className="of-form"><p>Nie ma jeszcze cennika, więc nie ma czego wybrać. Dodasz go w: Więcej, Cenniki.</p><button type="button" className="btn duzy" onClick={zamknij}>Zamknij</button></div>;
  return <Formularz<Pozycja> start={p} k={k} zapisz={zapisz} zamknij={zamknij} dodatkowo={usun && <button type="button" className="dz-lnk of-usun" onClick={usun}>Usuń to okno</button>}>{(v, set) => {
    const prod = produkty.find(x => x.code.toLowerCase() === (v.produkt ?? '').toLowerCase());
    const tk = prod ? d.cennik.fabrics.filter(t => t.price_list_id === prod.price_list_id && (!t.products.length || t.products.includes(prod.code))) : [];
    const dod = prod ? d.cennik.extras.filter(e => !e.usluga && (e.product_id === prod.id || (!e.product_id && e.price_list_id === prod.price_list_id))) : [];
    return <>
      <label className="fld">Pomieszczenie<input className="in" placeholder="np. salon" value={v.pomieszczenie ?? ''} onChange={e => set({ pomieszczenie: e.target.value || null })} /></label>
      <label className="fld">Produkt<select className="in" value={prod?.code ?? (v.produkt ?? '')} onChange={e => set({ produkt: e.target.value || null, tkanina: null, dodatki: [] })}>
        {!prod && <option value={v.produkt ?? ''}>{v.produkt ? `„${v.produkt}” (nie ma w cenniku)` : 'Wybierz…'}</option>}
        {listy.map(l => <optgroup key={l.id} label={`${l.supplier}: ${l.name}`}>{produkty.filter(x => x.price_list_id === l.id).map(x => <option key={x.id} value={x.code}>{x.name}</option>)}</optgroup>)}</select></label>
      {tk.length > 0 && <label className="fld">{prod?.tryb === 'szt' ? 'Model' : 'Tkanina albo kolor'}<select className="in" value={v.tkanina ?? ''} onChange={e => set({ tkanina: e.target.value || null })}>
        <option value="">Wybierz…</option>{v.tkanina && !tk.some(t => t.code === v.tkanina) && <option value={v.tkanina}>„{v.tkanina}” (nie ma w cenniku)</option>}
        {tk.map(t => <option key={t.code} value={t.code}>{t.name}{t.grupa && prod?.tryb !== 'szt' ? `, grupa ${t.grupa}` : ''}{t.max_w ? `, do ${t.max_w} cm` : ''}</option>)}</select></label>}
      {v.razem_m2 != null && v.szer_cm == null && v.wys_cm == null && <div className="g2">
        <label className="fld">Razem m² (bez wymiarów)<PoleLiczba value={v.razem_m2} onChange={n => set({ razem_m2: n ?? 0 })} /></label>
        <label className="fld">Ile napędów<PoleLiczba calkowita value={v.napedow} onChange={n => set({ napedow: n })} /></label></div>}
      <div className="of-wymiary">
        {prod?.tryb !== 'szt' && <><label className="fld">Szerokość, cm<PoleLiczba value={v.szer_cm} onChange={n => set({ szer_cm: n })} /></label>
          <label className="fld">Wysokość, cm<PoleLiczba value={v.wys_cm} onChange={n => set({ wys_cm: n })} /></label></>}
        <label className="fld">Ile sztuk<PoleLiczba calkowita value={v.ilosc} onChange={n => set({ ilosc: n })} /></label></div>
      {dod.length > 0 && <div className="fld" role="group" aria-label="Dodatki">Dodatki<div className="chips">{dod.map(x => <button key={x.code} type="button" className="chip" aria-pressed={v.dodatki.includes(x.code)}
        onClick={() => set({ dodatki: v.dodatki.includes(x.code) ? v.dodatki.filter(c => c !== x.code) : [...v.dodatki, x.code] })}>{x.name}</button>)}</div></div>}
      {!wlasna ? <button type="button" className="dz-lnk" onClick={() => setWlasna(true)}>Wpisz własną cenę</button>
        : v.cena_brutto != null || p.cena_brutto != null ? <label className="fld">Własna cena za sztukę, z VAT (puste: z cennika)<PoleLiczba placeholder="z cennika" value={v.cena_brutto} onChange={n => set({ cena_brutto: n })} /></label>
        : <label className="fld">Własna cena za sztukę, netto bez VAT (puste: z cennika)<PoleLiczba placeholder="z cennika" value={v.cena_reczna} onChange={n => set({ cena_reczna: n })} /></label>}
      {r?.zrodlo && <p className="meta">Skąd cena: {r.zrodlo}{r.m2 ? `, powierzchnia ${opisM2Pozycji(r)}` : ''}</p>}
    </>;
  }}</Formularz>;
}

/** Klient w ofercie: pola i podpowiedzi z bazy (po telefonie albo nazwisku). */
function WyborKlienta({ k, onChange }: { k: Klient; onChange: (k: Klient) => void }) {
  const [hints, setHints] = useState<{ id: string; name: string; phone: string; address: string; firma: boolean }[]>([]);
  const [focus, setFocus] = useState(false);
  const fraza = (k.telefon && k.telefon.replace(/\D/g, '').length >= 5 ? k.telefon : k.imie_nazwisko) ?? '';
  useEffect(() => {
    if (!focus || fraza.trim().length < 3) { setHints([]); return; }
    const t = setTimeout(() => api('klient-szukaj', { q: fraza }).then(setHints).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [fraza, focus]);
  const inni = hints.filter(h => h.name !== k.imie_nazwisko || h.phone !== k.telefon);
  return <div className="cpick" onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}>
    <label className="fld">{k.firma ? 'Nazwa firmy' : 'Imię i nazwisko'}<input className="in" value={k.imie_nazwisko ?? ''} autoComplete="off" onChange={e => onChange({ ...k, imie_nazwisko: e.target.value })} /></label>
    {focus && inni.length > 0 && <div className="fld" role="group" aria-label="Klienci z bazy">Już są w bazie, dotknij, żeby wybrać:<ul className="wybor">{inni.slice(0, 4).map(h => <li key={h.id}><button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { onChange({ imie_nazwisko: h.name, telefon: h.phone, adres: h.address || k.adres, firma: h.firma }); setHints([]); }}>
      <b>{h.name}</b><small>{[h.phone, h.address].filter(Boolean).join(' · ')}</small></button></li>)}</ul></div>}
    <label className="fld">Telefon<input className="in" inputMode="tel" value={k.telefon ?? ''} autoComplete="off" onChange={e => onChange({ ...k, telefon: e.target.value })} /></label>
    <label className="fld">Adres montażu<input className="in" value={k.adres ?? ''} autoComplete="off" onChange={e => onChange({ ...k, adres: e.target.value })} /></label>
    <OsobaFirma v={!!k.firma} set={firma => onChange({ ...k, firma })} />
  </div>;
}

export function OsobaFirma({ v, set, disabled }: { v: boolean; set: (firma: boolean) => void; disabled?: boolean }) {
  return <div className="seg mini mt6" role="group" aria-label="Rodzaj klienta">{([[false, 'Osoba prywatna'], [true, 'Firma']] as const).map(([x, l]) =>
    <button key={l} type="button" disabled={disabled} aria-pressed={v === x} onClick={() => set(x)}>{l}</button>)}</div>;
}
