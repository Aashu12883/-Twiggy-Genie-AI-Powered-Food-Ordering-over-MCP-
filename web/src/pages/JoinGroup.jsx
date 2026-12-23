// /join: type an invite code (or paste the whole link) to open a group order. No account needed.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ErrorNote, Field, inputCls } from '../components/ui.jsx';

export default function JoinGroup() {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      // The server accepts any form (with/without "G", dashes, lowercase, full link) and returns the real code.
      const res = await fetch(`/api/groups/${encodeURIComponent(code.trim())}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message || 'Group not found.');
      nav(`/g/${data.code}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6">
        <div>
          <h1 className="text-xl font-bold">👥 Join a group order</h1>
          <p className="text-sm text-stone-500">Enter the invite code your friend shared, or paste their link. No account needed.</p>
        </div>
        <ErrorNote error={error} />
        <Field label="Invite code">
          <input className={`${inputCls} font-mono text-lg uppercase tracking-widest`} value={code} onChange={(e) => setCode(e.target.value)}
            placeholder="G7KP2MQX9" autoFocus required maxLength={200} autoComplete="off" />
        </Field>
        <Button disabled={busy || !code.trim()} className="w-full">{busy ? 'Finding…' : 'Join'}</Button>
      </form>
    </div>
  );
}
