'use client';
// Cenniki: ile doliczamy, produkty i ich ceny. Rzadkie ustawienia zwinięte. Na telefonie produkt otwiera się na osobnym ekranie (#cennik/<id>).
import { useEffect, useMemo, useState } from 'react';
import { Zwin } from './dzis.tsx';
import { Ikona } from './ikony.tsx';
import { Btn, api, data as dataPl, useP, useSzeroki, zl, type Cennik, type Data } from './ui.tsx';

/** Gotowe cenniki: pliki w lib/cenniki, wgrywa lib/cennik.ts wgrajCennikDostawcy. */
const DOSTAWCY = [
  { plik: 'rolety-zewnetrzne', supplier: 'Cennik własny', name: 'Rolety zewnętrzne 2026' },
  { plik: 'kallipso-moskitiery', supplier: 'Kallipso', name: 'Moskitiery 2026' },
  { plik: 'kallipso-zaluzje', supplier: 'Kallipso', name: 'Żaluzje poziome 2026' },
];
const TRYB: Record<string, string> = { m2: 'cena za m²', szt: 'cena za sztukę', siatka: 'cena według wymiaru' };
const zlotych = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

function Lista({ l, owner }: { l: Cennik['lists'][number]; owner: boolean }) {
  const { act } = useP();
  const zapisz = (k: string, pole: object, ok: string) => act(k + l.id, 'cennik-ustaw', { id: l.id, ...pole }, { ok });
  // przykład tylko tam, gdzie da się go policzyć w pamięci: bez odejmowania VAT dostawcy
  const przyklad = l.ceny_sprzedazy || l.klient_brutto || !l.ceny_z_vat ? `Na przykład 100 zł z cennika to ${zlotych(100 + l.narzut_pct)} zł dla klienta${l.ceny_sprzedazy || l.klient_brutto ? '' : ' plus VAT'}.` : 'Tyle dodajemy do ceny z cennika.';
  return <section className="card cn-lista">
    <header><h2>{l.supplier}</h2><p>{l.name}{!l.active && <b className="dz-uwaga"> · wyłączony</b>}</p></header>
    <Procent label="Ile doliczamy do ceny" v={l.narzut_pct} disabled={!owner} onSave={v => zapisz('nz', { narzut_pct: v }, 'Zapisane')} help={przyklad} />
    {l.ceny_sprzedazy && <Procent label="Montaż" v={l.montaz_pct ?? 0} disabled={!owner} onSave={v => zapisz('mp', { montaz_pct: v }, 'Zapisane')} help="Procent ceny z napędem, doliczany zawsze. Wpisz 0, a policzymy montaż za sztukę." />}
    <Zwin tytul="VAT i pozostałe ustawienia" zawsze><div className="zl-w">
      {([['vat_osoba', 'VAT dla osoby prywatnej'], ['vat_firma', 'VAT dla firmy']] as const).map(([pole, etykieta]) => <label key={pole} className="fld">{etykieta}
        <select className="in" value={l[pole] ?? ''} disabled={!owner} onChange={e => zapisz(pole, { [pole]: e.target.value }, 'Zapisane')}>
          <option value="">Taki, jak na ofercie</option>{[0, 5, 8, 23].map(x => <option key={x} value={x}>{x}%</option>)}</select></label>)}
      {!l.ceny_sprzedazy && <>
        <Procent label="VAT zawarty w cenach dostawcy" v={l.ceny_z_vat ?? 0} disabled={!owner} onSave={v => zapisz('vz', { ceny_z_vat: v }, 'Zapisane')} help="Wpisz 0, jeśli ceny w cenniku są netto." />
        <Procent label="Nasz rabat u dostawcy" v={l.rabat_pct} disabled={!owner} onSave={v => zapisz('rb', { rabat_pct: v }, 'Zapisane')} help="Służy tylko do liczenia zarobku. Klient go nie widzi." />
        <Tak label="Montaż jest już w cenie" opis="Oferta nie dolicza go osobno." v={l.montaz_w_cenie} disabled={!owner} set={v => zapisz('mc', { montaz_w_cenie: v }, 'Zapisane')} />
        <Tak label="Doliczaj do ceny z VAT" opis="Na przykład 123 zł z VAT i 30% to 159,90 zł, przy każdej stawce VAT." v={l.klient_brutto} disabled={!owner} set={v => zapisz('kb', { klient_brutto: v }, 'Zapisane')} /></>}
      <p className="meta">Produktów: {l.produkty}{l.valid_from ? `, cennik ważny od ${dataPl(l.valid_from)}` : ''}</p>
      {owner && <Btn k={'akt' + l.id} cls="duzy" onClick={() => zapisz('akt', { active: !l.active }, l.active ? 'Cennik wyłączony' : 'Cennik włączony')}>{l.active ? 'Wyłącz ten cennik' : 'Włącz ten cennik'}</Btn>}
    </div></Zwin>
  </section>;
}

/** Przełącznik tak/nie: cały wiersz klikalny, pod nazwą zdanie, co się stanie. */
export function Tak({ label, opis, v, set, disabled }: { label: string; opis: string; v: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return <label className="tak"><span><b>{label}</b><small>{opis}</small></span><input type="checkbox" role="switch" checked={v} disabled={disabled} onChange={e => set(e.target.checked)} /></label>;
}

export function CennikTab({ d }: { d: Data }) {
  const { act, go, sel } = useP();
  const szeroki = useSzeroki();
  const k = d.cennik;
  const [obok, setObok] = useState<string | null>(null);
  const doWgrania = DOSTAWCY.filter(x => !k.lists.some(l => l.supplier === x.supplier && l.name === x.name));
  const wgraj = d.owner && doWgrania.length > 0 && <div className="cn-wgraj">{doWgrania.map(x => <Btn key={x.plik} k={'dost' + x.plik} cls="duzy" onClick={() => act('dost' + x.plik, 'cennik-dostawcy', { plik: x.plik }, { ok: `Dodany cennik: ${x.name}` })}><Ikona n="plus" s={20} />{x.name}</Btn>)}</div>;
  if (!k.lists.length) return <div className="card dz-pusto cn-pusto"><b>Nie ma jeszcze cennika.</b> {d.owner ? 'Wybierz, z którego chcesz liczyć ceny:' : 'Cennik dodaje właściciel.'}
    {wgraj}{d.owner && <Btn k="przyklad" cls="duzy cichy" onClick={() => act('przyklad', 'cennik-przyklad', {}, { ok: 'Przykładowy cennik dodany' })}>Dodaj cennik na próbę</Btn>}</div>;
  const prod = k.products.find(p => p.id === (sel || (szeroki ? obok ?? k.products[0]?.id : null)));
  const uslugi = k.extras.filter(e => e.usluga);
  return <div className={'cn-uklad' + (sel ? ' karta-otwarta' : '')}>
    <div className="cn-lewa">
      {k.lists.map(l => <Lista key={l.id} l={l} owner={d.owner} />)}
      {k.lists.map(l => { const p = k.products.filter(p => p.price_list_id === l.id); return p.length > 0 && <section key={l.id} className="dz-blok"><h2>{k.lists.length > 1 ? `Ceny: ${l.name}` : 'Ceny produktów'}</h2>
        <ul className="card dz-lista zl-lista">{p.map(p => <li key={p.id}><button type="button" className="zl-wiersz" aria-current={p.id === prod?.id || undefined} onClick={() => { if (szeroki) { setObok(p.id); if (sel) go('cennik'); } else go('cennik', p.id); }}>
          <b>{p.name}</b><Ikona n="dalej" s={20} /><span className="opis">{TRYB[p.tryb]}{p.reczne ? `, poprawionych ręcznie: ${p.reczne}` : ''}</span>{p.niepewne > 0 && <span className="stan czeka">Ceny do sprawdzenia: {p.niepewne}</span>}</button></li>)}</ul></section>; })}
      {uslugi.length > 0 && <section className="dz-blok"><h2>Usługi</h2><div className="card cn-pola">{uslugi.map(e => <Kwota key={e.id} label={e.name} v={e.wartosc_reczna ?? e.wartosc} disabled={!d.owner} onSave={v => act('ex' + e.id, 'cennik-dodatek', { id: e.id, wartosc: v }, { ok: 'Zapisane' })} />)}</div></section>}
      {wgraj && <section className="dz-blok"><h2>Dodaj gotowy cennik</h2>{wgraj}</section>}
    </div>
    <div className="cn-prawa">{prod && <div className="card pad cn-siatka"><Siatka key={prod.id} p={prod} k={k} owner={d.owner} /></div>}</div>
  </div>;
}

function Pole({ label, v, onSave, disabled, jed, help, wymagane }: { label: string; v: number | null; onSave: (v: string) => void; disabled?: boolean; jed: string; help?: string; wymagane?: boolean }) {
  const tekst = v == null ? '' : String(v).replace('.', ',');
  const [x, setX] = useState(tekst);
  useEffect(() => setX(tekst), [tekst]);
  return <label className="cn-pole"><span><b>{label}</b>{help && <small>{help}</small>}</span><span className="cn-ile"><input className="in" value={x} disabled={disabled} inputMode="decimal" onChange={e => setX(e.target.value)} onBlur={() => { if (wymagane && !x.trim()) setX(tekst); else if (x !== tekst) onSave(x); }} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />{jed}</span></label>;
}
/** Puste pole to nie „0%”: zostaje poprzednia wartość. */
const Procent = (p: { label: string; v: number; onSave: (v: string) => void; disabled?: boolean; help?: string }) => <Pole {...p} jed="%" wymagane />;
const Kwota = ({ jed = 'zł', ...p }: { label: string; v: number | null; onSave: (v: string) => void; disabled?: boolean; jed?: string }) => <Pole {...p} jed={jed} />;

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
    <p className="meta mt8">{lista?.ceny_sprzedazy ? 'Końcowe ceny dla klienta, brutto' : 'Ceny katalogowe'} {lista?.ceny_sprzedazy ? '' : lista?.ceny_z_vat ? `z VAT ${lista.ceny_z_vat}%` : 'netto'} w zł. Kliknij cenę, żeby ją zmienić. <span className="man-l">Pogrubione</span> są zmienione ręcznie i zostaną, gdy przyjdzie nowy cennik.{cells.some(c => c.pewnosc === 'niepewne') && ' Żółte wyglądają na błąd druku, sprawdź je u dostawcy.'}{cells.some(c => c.pewnosc === 'bez_gwarancji') && ' Szare są ponad limitem gwarancji producenta.'}</p>
    {tk.length > 0 && p.tryb !== 'szt' && <><h3 className="sec">Tkaniny i kolory</h3><div className="chips">{tk.filter(t => !grupa || t.grupa === grupa).map(t => <span key={t.code} className="ctag">{t.name} <b>{t.code}</b></span>)}</div></>}
    {dod.length > 0 && <><h3 className="sec">Dodatki</h3>{dod.map(e => e.progi ? <p key={e.id} className="meta"><b>{e.name}</b>: {e.progi.map(([s, v]) => `do ${String(s).replace('.', ',')} cm ${v} zł`).join(', ')}</p> : <Kwota key={e.id} label={e.name} jed={e.rodzaj === 'procent' ? '%' : e.rodzaj === 'za_m2' ? 'zł/m²' : e.rodzaj === 'za_mb' ? 'zł/mb' : 'zł/szt.'} v={e.wartosc_reczna ?? e.wartosc} disabled={!owner}
      onSave={v => act('ex' + e.id, 'cennik-dodatek', { id: e.id, wartosc: v }, { ok: 'Zapisane' })} />)}</>}
  </>;
}
