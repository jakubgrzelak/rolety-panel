'use client';
// Znak firmy Wertikal (koło z listwami rolety), rysowany w SVG: ostry w każdym rozmiarze, działa na jasnym i ciemnym tle.
import { useId } from 'react';

export function Znak({ size = 34 }: { size?: number }) {
  const m = 'wz' + useId().replace(/:/g, '');
  return <svg className="znak" viewBox="0 0 38 40" width={size * 0.95} height={size} aria-hidden="true">
    <mask id={m}><rect width="38" height="40" fill="#fff" /><rect x="14" y="11" width="30" height="19.2" fill="#000" /></mask>
    <circle cx="18" cy="20" r="18" fill="#A4C93D" mask={`url(#${m})`} />
    <g fill="#A4C93D"><rect x="16" y="13.4" width="18" height="3.2" rx=".5" /><rect x="16" y="19" width="20" height="3.2" rx=".5" /><rect x="16" y="24.6" width="18" height="3.2" rx=".5" /></g>
  </svg>;
}
