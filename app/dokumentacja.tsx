'use client';
// Dokumentacja w karcie zlecenia: wpisy z bota i z panelu (zdjęcia, PDF, opisy). Zakład tylko ogląda, monter może też dodać zdjęcie; obaj bez wpisów z cenami.
import { useRef, useState } from 'react';
import { Galeria } from './galeria.tsx';
import { Ikona } from './ikony.tsx';
import { Btn, kiedy, useP, type Zlecenie } from './ui.tsx';

export interface Wpis { id: string; opis: string; z_cenami: boolean; source: string; created_by: string; created_at: string; pliki: { id: string; url: string | null; pdf: boolean; nazwa: string }[] }

const MAX_PDF = 3 * 1024 * 1024;   // żądanie na Vercelu ma limit 4,5 MB, a base64 powiększa plik o 1/3
const b64 = (b: Blob) => new Promise<string>((ok, zle) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => zle(r.error); r.readAsDataURL(b); });

/** Zdjęcie z telefonu ma kilka MB: zmniejszamy w przeglądarce, serwer jeszcze dociska do ~0,5 MB. */
async function przygotuj(f: File) {
  if (f.type === 'application/pdf') {
    if (f.size > MAX_PDF) throw new Error(`${f.name}: PDF ponad 3 MB wyślij botowi na Telegramie.`);
    return { nazwa: f.name, mime: f.type, b64: await b64(f) };
  }
  const img = await createImageBitmap(f).catch(() => { throw new Error(`${f.name}: nie da się otworzyć tego zdjęcia.`); });
  const s = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) throw new Error(`${f.name}: nie da się otworzyć tego zdjęcia.`);
  return { nazwa: f.name, mime: 'image/jpeg', b64: await b64(blob) };
}

/** tylkoNowy: sam formularz (z „Dodaj”), bez listy wpisów; wywoływane po zapisie albo rezygnacji. */
export function Dokumentacja({ z, wpisy, ogr, monter, tylkoNowy }: { z: Pick<Zlecenie, 'id'>; wpisy: Wpis[] | null; ogr: boolean; monter?: boolean; tylkoNowy?: (zapisane: boolean) => void }) {
  const { act, ask } = useP();
  const [nowy, setNowy] = useState<null | { opis: string; z_cenami: boolean; pliki: File[] }>(tylkoNowy ? { opis: '', z_cenami: false, pliki: [] } : null);
  const [blad, setBlad] = useState<string | null>(null);
  const [trwa, setTrwa] = useState(false);
  const pole = useRef<HTMLInputElement>(null);
  const moze = !ogr || monter;
  if (!moze && !wpisy?.length) return null;

  const zapisz = async () => {
    if (!nowy) return;
    setBlad(null); setTrwa(true);
    try {
      const pliki = []; for (const f of nowy.pliki) pliki.push(await przygotuj(f));
      let wpis: string | undefined;
      for (const [i, plik] of (pliki.length ? pliki : [null]).entries()) {
        const r = await act('dok' + z.id, 'dok-dodaj', { order_id: z.id, wpis_id: wpis, opis: nowy.opis, z_cenami: nowy.z_cenami, plik }, i === Math.max(0, pliki.length - 1) ? { ok: 'Dodane do dokumentacji' } : { quiet: true });
        if (!r) { if (wpis) setNowy(n => n && { ...n, opis: '', pliki: n.pliki.slice(i) }); return; }   // zapisane pliki nie pójdą drugi raz
        wpis = r.id;
      }
      setNowy(null); tylkoNowy?.(true);
    } catch (e) { setBlad(e instanceof Error ? e.message : String(e)); } finally { setTrwa(false); }
  };

  const formularz = nowy && <div className="dok-nowy">
      <input ref={pole} type="file" hidden multiple accept="image/*,application/pdf" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; setNowy({ ...nowy, pliki: [...nowy.pliki, ...f].slice(0, 10) }); }} />
      <div className="dok-foto"><button type="button" className="btn duzy w100" onClick={() => pole.current?.click()}><Ikona n="foto" s={20} />{ogr ? 'Zrób albo wybierz zdjęcie' : 'Zdjęcia lub PDF'}</button>
        {nowy.pliki.length > 0 && <span className="meta">wybrane: {nowy.pliki.length} <button className="lnk sm" onClick={() => setNowy({ ...nowy, pliki: [] })}>wyczyść</button></span>}</div>
      <textarea className="in" rows={3} aria-label="Opis" placeholder="Opis, np. okno łukowe, montaż na kątownikach" value={nowy.opis} onChange={e => setNowy({ ...nowy, opis: e.target.value })} />
      {!ogr && <label className="row nowrap mt8"><input type="checkbox" checked={nowy.z_cenami} onChange={e => setNowy({ ...nowy, z_cenami: e.target.checked })} /><span>Są tu ceny (zakład i monter nie zobaczą)</span></label>}
      {blad && <p className="bad mt6" role="alert">{blad}</p>}
      <div className="dz-para"><Btn k={'dok' + z.id} cls="duzy pri" disabled={trwa || (!nowy.opis.trim() && !nowy.pliki.length)} onClick={zapisz}>Zapisz</Btn>
        <button type="button" className="btn duzy" disabled={trwa} onClick={() => { setNowy(null); setBlad(null); tylkoNowy?.(false); }}>Anuluj</button></div>
    </div>;
  if (tylkoNowy) return formularz;
  return <div className="sec">
    <div className="row between"><h3 className="mt0">Dokumentacja{wpisy?.length ? <span className="ccount">{wpisy.length}</span> : null}</h3>
      {moze && !nowy && <button className="btn sm" onClick={() => setNowy({ opis: '', z_cenami: false, pliki: [] })}>+ Dodaj</button>}</div>
    {formularz}
    {!wpisy ? <span className="sk" style={{ height: 60 }} /> : !wpisy.length ? !nowy && <p className="meta">Jeszcze nic nie ma. {ogr ? 'Kliknij „Dodaj”, żeby dołączyć zdjęcie.' : 'Wyślij botowi zdjęcie z nazwiskiem klienta albo kliknij „Dodaj”.'}</p> :
      <ul className="dok">{wpisy.map(w => <li key={w.id}>
        {w.opis && <p className="pre">{w.opis}</p>}
        {w.pliki.length > 0 && <Galeria urls={w.pliki.map(p => p.url)} nazwy={w.pliki.map(p => p.nazwa)} alt="zdjęcie z dokumentacji" />}
        <div className="meta">{kiedy(w.created_at)} · {w.created_by.replace(/^telegram:/, 'Telegram: ')}{w.z_cenami && ' · zakład i monter nie widzą'}
          {!ogr && <> · <button className="lnk sm" onClick={() => act('dc' + w.id, 'dok-ceny', { id: w.id, z_cenami: !w.z_cenami }, { ok: 'Zapisane' })}>{w.z_cenami ? 'pokaż im' : 'ukryj przed zakładem'}</button>
            {' · '}<button className="lnk sm bad" onClick={() => ask({ title: 'Usunąć ten wpis?', text: 'Zdjęcia i opis znikną na stałe.', yes: 'Usuń', bad: true, onYes: () => act('du' + w.id, 'dok-usun', { id: w.id }, { ok: 'Usunięte' }) })}>usuń</button></>}</div>
      </li>)}</ul>}
  </div>;
}
