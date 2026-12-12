'use client';
// Znak firmy Wertikal (koło z żaluzją) jako wektor odrysowany z oryginalnego logo: ostry w każdym rozmiarze, przezroczyste wycięcia (działa na jasnym i ciemnym tle).
import { useId } from 'react';

export function Znak({ size = 34 }: { size?: number }) {
  const m = 'wz' + useId().replace(/:/g, '');
  return <svg className="znak" viewBox="205 144 884 888" width={size} height={size} aria-hidden="true">
    <mask id={m}><rect width="1400" height="1200" fill="#fff" /><g fill="#000"><path d="M609 284H1300V398H496Z" /><path d="M609 441H1300V550H496Z" /><path d="M606 594H1300V704H496Z" /><path d="M606 748H1300V859H491Z" /><rect x="821" y="390" width="36" height="366" /></g></mask>
    <circle cx="647" cy="588" r="436" fill="#95C802" mask={`url(#${m})`} />
  </svg>;
}
