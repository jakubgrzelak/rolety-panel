'use client';
import { useState } from 'react';
import { Znak } from '../logo.tsx';

export default function Login() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
        <h1><Znak size={40} /><span>Wertikal<small>panel firmy · logowanie</small></span></h1>
        <label>E-mail<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Hasło<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="err">{error}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Loguję…' : 'Zaloguj'}</button>
      </form>
    </main>
  );
}
