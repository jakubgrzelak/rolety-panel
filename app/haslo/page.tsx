'use client';
import { useEffect, useState } from 'react';

export default function SetPassword() {
  const [t, setT] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setT(new URLSearchParams(location.search).get('t') ?? ''); }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? '');
    if (password.length < 10) return setError('Hasło musi mieć co najmniej 10 znaków.');
    if (password !== f.get('password2')) return setError('Hasła się różnią.');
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
        <h1>Ustaw hasło<small>panel firmy</small></h1>
        {!t && <p className="err">Brak kodu w linku. Otwórz link dokładnie taki, jaki dostałeś.</p>}
        <label>Nowe hasło (min. 10 znaków)<input name="password" type="password" autoComplete="new-password" required autoFocus minLength={10} /></label>
        <label>Powtórz hasło<input name="password2" type="password" autoComplete="new-password" required /></label>
        {error && <p className="err">{error}</p>}
        <button className="btn pri" disabled={busy || !t}>{busy ? 'Zapisuję…' : 'Ustaw hasło i wejdź'}</button>
      </form>
    </main>
  );
}
