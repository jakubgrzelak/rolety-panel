'use client';
// „Wyślij klientowi”: gotowy tekst oferty do SMS-a, WhatsAppa albo do udostępnienia razem z PDF. Wysyła człowiek ze swojego telefonu.
import { useEffect, useState } from 'react';
import { Ikona } from './ikony.tsx';
import { Btn, api, nrOferty, useP, type Oferta } from './ui.tsx';

/** Numer do linków: „601 234 567” → 48601234567, „+49 170…” zostaje. */
const numer = (t: string | null) => {
  const c = (t ?? '').replace(/\D/g, '').replace(/^00/, '');
  return c.length === 9 ? '48' + c : c.length > 9 ? c : '';
};

export function WyslijOferte({ o, zamknij }: { o: Oferta; zamknij: () => void }) {
  const { act, toast } = useP();
  const [tekst, setTekst] = useState<string | null>(null);
  const [zmiana, setZmiana] = useState(false);
  const [pdf, setPdf] = useState<File | null>(null);
  useEffect(() => {
    api('oferta-tekst', { id: o.id }).then(r => setTekst(r.tekst)).catch(e => { toast(e.message, true); zamknij(); });
    // PDF pobieramy od razu: telefon otwiera okno udostępniania tylko tuż po dotknięciu przycisku
    if (typeof navigator.share === 'function') fetch(`/api/oferta/${o.id}/pdf`).then(r => r.ok ? r.blob() : Promise.reject()).then(b => {
      const f = new File([b], `Oferta-${nrOferty(o).replace('/', '-')}.pdf`, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [f] })) setPdf(f);
    }).catch(() => {});
  }, [o.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tel = numer(o.klient.telefon), t = encodeURIComponent(tekst ?? '');
  const udostepnij = () => navigator.share({ files: [pdf!], text: tekst! }).catch(e => { if (e?.name !== 'AbortError') toast('Nie udało się otworzyć udostępniania. Użyj SMS albo „Kopiuj tekst”.', true); });
  const kopiuj = () => navigator.clipboard.writeText(tekst!).then(() => toast('Tekst skopiowany'), () => toast('Nie udało się skopiować. Przytrzymaj tekst i skopiuj ręcznie.', true));
  return <>
    <div className="chg-back" onClick={zamknij} />
    <div className="dodaj wyslij" role="dialog" aria-modal="true" aria-label="Wyślij ofertę klientowi">
      <div className="dodaj-g"><h2>Jak wysłać ofertę?</h2><button type="button" className="ikb" aria-label="Zamknij" autoFocus onClick={zamknij}><Ikona n="x" /></button></div>
      <p className="meta">{[o.klient.imie_nazwisko, o.klient.telefon].filter(Boolean).join(', ')}</p>
      {tekst == null ? <span className="sk" style={{ height: 180 }} /> : <>
        {zmiana ? <textarea className="in" rows={10} value={tekst} onChange={e => setTekst(e.target.value)} aria-label="Tekst dla klienta" /> : <div className="wyslij-t"><p className="pre">{tekst}</p></div>}
        <button type="button" className="dz-lnk wyslij-l" onClick={() => setZmiana(!zmiana)}><Ikona n={zmiana ? 'ok' : 'olowek'} s={20} />{zmiana ? 'Gotowe' : 'Zmień tekst'}</button>
        {pdf && <><button type="button" className="btn duzy pri" onClick={udostepnij}><Ikona n="plik" s={20} />Wyślij PDF z tekstem</button><p className="meta srodek">Telefon zapyta, czym wysłać: WhatsApp, Messenger albo e-mail.</p></>}
        {tel && <div className="dz-para">
          <a className={'btn duzy' + (pdf ? '' : ' pri')} href={`https://wa.me/${tel}?text=${t}`} target="_blank" rel="noreferrer">WhatsApp</a>
          <a className="btn duzy tylko-tel" href={`sms:+${tel}?&body=${t}`}>SMS</a></div>}
        <div className="dz-para">{!pdf && <a className="btn duzy" href={`/api/oferta/${o.id}/pdf`} target="_blank" rel="noreferrer"><Ikona n="plik" s={20} />Otwórz PDF</a>}<button type="button" className="btn duzy" onClick={kopiuj}>Skopiuj tekst</button></div>
        {!tel && <p className="meta">Nie ma numeru telefonu klienta, więc nie da się stąd otworzyć WhatsAppa ani SMS-a.</p>}
        {o.status === 'gotowa' && <div className="wyslij-czy"><b>Czy oferta poszła do klienta?</b><div className="dz-para">
          <Btn k={'wys' + o.id} cls="duzy ton" onClick={async () => { if (await act('wys' + o.id, 'oferta-status', { id: o.id, status: 'wyslana' }, { ok: 'Zapisane. Przypomnimy, gdy klient się nie odezwie.' })) zamknij(); }}><Ikona n="ok" s={20} />Tak, wysłana</Btn>
          <button type="button" className="btn duzy" onClick={zamknij}>Jeszcze nie</button></div></div>}
      </>}
    </div>
  </>;
}
