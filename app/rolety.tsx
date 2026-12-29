'use client';
// Zakładki firmy roletowej: Klienci (historia po telefonie / nazwisku), Cennik.
import { useEffect, useMemo, useState } from 'react';
import { OsobaFirma } from './oferta.tsx';
import { Btn, PoleLiczba, ETAP_PL, STATUS_OFERTY, api, data as dataPl, kiedy, useP, zl, type Cennik, type Data, type Klient } from './ui.tsx';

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
