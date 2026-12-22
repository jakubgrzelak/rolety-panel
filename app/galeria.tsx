'use client';
// Miniatury zdjęć z podglądem na całym ekranie: strzałki / przesunięcie palcem między zdjęciami, Esc albo klik w tło zamyka.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const pdf = (u: string) => /\.pdf(\?|$)/i.test(u);

export function Galeria({ urls, alt = 'zdjęcie z pomiaru', className = 'thumbs', nazwy }: { urls: (string | null | undefined)[]; alt?: string; className?: string; nazwy?: string[] }) {
  const [i, setI] = useState<number | null>(null);
  const gotowe = urls.filter((u): u is string => !!u && !pdf(u));
  return <>
    <div className={className}>{urls.map((u, k) => u && pdf(u)
      ? <a key={k} className="thumb pdf" href={u} target="_blank" rel="noreferrer">📄<span>{nazwy?.[k] || 'Plik PDF'}</span></a>
      : u
      ? <button key={k} type="button" className="thumb-b" onClick={() => setI(gotowe.indexOf(u))} aria-label={`Pokaż ${alt} ${k + 1}`}><img src={u} alt={alt} loading="lazy" /></button>
      : <span key={k} className="sk thumb" />)}</div>
    {i != null && gotowe[i] && createPortal(<Podglad urls={gotowe} i={i} setI={setI} alt={alt} />, document.body)}   {/* do body: panel boczny ma własny stos warstw */}
  </>;
}

function Podglad({ urls, i, setI, alt }: { urls: string[]; i: number; setI: (i: number | null) => void; alt: string }) {
  const n = urls.length;
  const idz = useCallback((d: number) => setI((i + d + n) % n), [i, n, setI]);
  const start = useRef<number | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setI(null); else if (e.key === 'ArrowRight') idz(1); else if (e.key === 'ArrowLeft') idz(-1); };
    window.addEventListener('keydown', k);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ov; };
  }, [idz, setI]);
  return <div className="lbox" role="dialog" aria-modal="true" aria-label="Podgląd zdjęcia" onClick={() => setI(null)}
    onTouchStart={e => { start.current = e.touches[0].clientX; }}
    onTouchEnd={e => { if (start.current == null || n < 2) return; const dx = e.changedTouches[0].clientX - start.current; start.current = null; if (Math.abs(dx) > 50) idz(dx < 0 ? 1 : -1); }}>
    <img src={urls[i]} alt={alt} onClick={e => e.stopPropagation()} />
    <div className="lbox-bar" onClick={e => e.stopPropagation()}>
      {n > 1 && <span className="lbox-n">{i + 1} / {n}</span>}
      <a className="hb" href={urls[i]} target="_blank" rel="noreferrer">Oryginał</a>
      <button type="button" className="hb" onClick={() => setI(null)} aria-label="Zamknij">✕</button>
    </div>
    {n > 1 && <>
      <button type="button" className="lbox-nav l" onClick={e => { e.stopPropagation(); idz(-1); }} aria-label="Poprzednie">‹</button>
      <button type="button" className="lbox-nav r" onClick={e => { e.stopPropagation(); idz(1); }} aria-label="Następne">›</button>
    </>}
  </div>;
}
