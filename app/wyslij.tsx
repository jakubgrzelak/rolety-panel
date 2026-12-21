'use client';
// „Wyślij klientowi”: gotowy tekst oferty do SMS-a, WhatsAppa albo do udostępnienia razem z PDF. Wysyła człowiek ze swojego telefonu.
import { useEffect, useState } from 'react';
import { Btn, api, nrOferty, useP, type Oferta } from './ui.tsx';

/** Numer do linków: „601 234 567” → 48601234567, „+49 170…” zostaje. */
const numer = (t: string | null) => {
  const c = (t ?? '').replace(/\D/g, '').replace(/^00/, '');
  return c.length === 9 ? '48' + c : c.length > 9 ? c : '';
};

export function WyslijOferte({ o, zamknij }: { o: Oferta; zamknij: () => void }) {
  const { act, toast } = useP();
  const [tekst, setTekst] = useState<string | null>(null);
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
    <div className="chg sheet wyslij" role="dialog" aria-modal="true" aria-label="Wyślij ofertę klientowi">
      <div className="row between"><b className="big">Wyślij ofertę {nrOferty(o)}</b><button className="btn" onClick={zamknij}>Zamknij</button></div>
      {tekst == null ? <span className="sk mt8" style={{ height: 140 }} /> : <>
        <p className="bubble pre wyslij-t">{tekst}</p>
        <div className="wyslij-p">
          {tel && <a className="btn pri" href={`sms:+${tel}?&body=${t}`}>SMS</a>}
          {tel && <a className="btn pri" href={`https://wa.me/${tel}?text=${t}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          {pdf && <button className="btn" onClick={udostepnij}>Tekst i PDF</button>}
          <button className="btn" onClick={kopiuj}>Kopiuj tekst</button>
        </div>
        {!tel && <p className="meta mt8">Klient nie ma wpisanego numeru telefonu, więc nie ma przycisków SMS i WhatsApp.</p>}
        {o.status === 'gotowa' && <Btn k={'wys' + o.id} cls="ok wyslij-ok" onClick={async () => { if (await act('wys' + o.id, 'oferta-status', { id: o.id, status: 'wyslana' }, { ok: 'Oznaczona jako wysłana' })) zamknij(); }}>✓ Wysłałem, oznacz ofertę</Btn>}
      </>}
    </div>
  </>;
}
