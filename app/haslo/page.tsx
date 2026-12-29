'use client';
import { useEffect, useState } from 'react';
import { Znak } from '../logo.tsx';

export default function SetPassword() {
  const [t, setT] = useState<string | null>(null);
  const [widac, setWidac] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setT(new URLSearchParams(location.search).get('t') ?? ''); }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? '');
    if (password.length < 10) return setError('Hasło musi mieć co najmniej 10 znaków.');
    if (password !== f.get('password2')) return setError('Hasła są różne. Wpisz dwa razy to samo.');
    setBusy(true); setError('');
    const r = await fetch('/api/auth/haslo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, password }),
    });
    if (r.ok) location.replace('/');   // „wstecz” z panelu nie wraca na ten ekran
    else { setError((await r.json().catch(() => ({}))).blad ?? 'Nie udało się ustawić hasła.'); setBusy(false); }
  }
  return (
    <main className="login">
      <form onSubmit={submit} className="card">
        <h1><Znak size={40} /><span>Wertikal<small>Ustaw swoje hasło</small></span></h1>
        {t === '' ? <p className="err" role="alert">Ten link jest niepełny. Otwórz go jeszcze raz prosto z wiadomości albo poproś o nowy.</p> : <p>Co najmniej 10 znaków. Dobre są trzy zwykłe słowa.</p>}
        <label>Nowe hasło<input name="password" type={widac ? 'text' : 'password'} autoComplete="new-password" required autoFocus minLength={10} /></label>
        <label>Powtórz hasło<input name="password2" type={widac ? 'text' : 'password'} autoComplete="new-password" required /></label>
        <label className="pokaz"><input type="checkbox" checked={widac} onChange={e => setWidac(e.target.checked)} />Pokaż hasło</label>
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn pri" disabled={busy || !t}>{busy ? 'Zapisuję…' : 'Zapisz i wejdź'}</button>
      </form>
    </main>
  );
}
