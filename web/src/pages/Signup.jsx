import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Button, ErrorNote, Field, inputCls } from '../components/ui.jsx';
import ProfileFields, { emptyProfile, profileToBody } from '../components/ProfileFields.jsx';

export default function Signup() {
  const { user, signup } = useAuth();
  const nav = useNavigate();
  const [account, setAccount] = useState({ name: '', email: '', password: '' });
  const [profile, setProfile] = useState(emptyProfile);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signup({ ...account, ...profileToBody(profile) });
      nav('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto my-10 max-w-xl px-4">
      <h1 className="mb-1 text-2xl font-bold">Create your Twiggy account</h1>
      <p className="mb-6 text-sm text-stone-500">Your diet and allergens are enforced on every order — by code, not just by the AI.</p>
      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <Field label="Name"><input className={inputCls} value={account.name} onChange={(e) => setAccount({ ...account, name: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email"><input type="email" required className={inputCls} value={account.email} onChange={(e) => setAccount({ ...account, email: e.target.value })} /></Field>
          <Field label="Password" hint="At least 8 characters"><input type="password" required minLength={8} className={inputCls} value={account.password} onChange={(e) => setAccount({ ...account, password: e.target.value })} /></Field>
        </div>
        <hr className="border-stone-100" />
        <ProfileFields value={profile} onChange={setProfile} />
        <ErrorNote error={error} />
        <Button disabled={busy} className="w-full">{busy ? 'Creating…' : 'Sign up'}</Button>
        <p className="text-center text-sm text-stone-500">Have an account? <Link to="/login" className="font-medium text-brand-700">Log in</Link></p>
      </form>
    </div>
  );
}
