'use client';
import { useState } from 'react';
import { Znak } from '../logo.tsx';

export default function Login() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [widac, setWidac] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError('');
    const f = new FormData(e.currentTarget);
    const r = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: f.get('email'), password: f.get('password') }),
    });
    if (r.ok) location.replace('/');   // „wstecz” z panelu nie wraca na ten ekran
    else { setError((await r.json().catch(() => ({}))).blad ?? 'Nie udało się zalogować.'); setBusy(false); }
  }
  return (
    <main className="login">
      <form onSubmit={submit} className="card">
        <h1><Znak size={40} /><span>Wertikal<small>Zaloguj się do panelu</small></span></h1>
        <label>E-mail<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Hasło<input name="password" type={widac ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" required /></label>
        <label className="pokaz"><input type="checkbox" checked={widac} onChange={e => setWidac(e.target.checked)} />Pokaż hasło</label>
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Loguję…' : 'Zaloguj'}</button>
        <details><summary>Nie pamiętam hasła</summary><p>Poproś właściciela firmy o nowy link do hasła. Wyśle go z panelu: Więcej, potem Zespół.</p></details>
      </form>
    </main>
  );
}
