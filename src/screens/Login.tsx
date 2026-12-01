import { useState } from 'react';
import { supabase } from '../supabase';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setErr('Giriş olmadı. E-posta ya da şifre hatalı olabilir.');
    setBusy(false);
  };

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="eyebrow">PLANLAYICI</div>
        <h1 className="h1">Hoş geldin</h1>
        <p className="muted">Bütçe uygulamasındaki e-posta ve şifrenle gir. Bir kez girince açık kalır.</p>
        <label className="label" htmlFor="email">E-posta</label>
        <input id="email" className="field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label className="label" htmlFor="password">Şifre</label>
        <input id="password" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {err && <p className="error">{err}</p>}
        <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Giriliyor…' : 'Giriş yap'}</button>
      </form>
    </main>
  );
}
