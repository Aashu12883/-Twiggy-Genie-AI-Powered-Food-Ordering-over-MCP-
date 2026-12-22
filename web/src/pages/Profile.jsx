import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Button, ErrorNote, Field, inputCls } from '../components/ui.jsx';
import ProfileFields, { profileToBody, userToProfile } from '../components/ProfileFields.jsx';

export default function Profile() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [profile, setProfile] = useState(userToProfile(user));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const d = await api('/api/me', { method: 'PATCH', body: { name, ...profileToBody(profile) } });
      setUser(d.user);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-6 px-4 py-6 lg:grid-cols-2">
      <form onSubmit={save} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold">Profile</h1>
        <Field label="Name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><input className={inputCls} value={user.email} disabled /></Field>
        <ProfileFields value={profile} onChange={setProfile} />
        <ErrorNote error={error} />
        <Button>{saved ? 'Saved ✓' : 'Save profile'}</Button>
      </form>
      <McpConnect />
    </div>
  );
}

/** Lets the user connect Claude Desktop / Cursor / MCP Inspector to their own Twiggy account. */
function McpConnect() {
  const [token, setToken] = useState('');
  const [copied, setCopied] = useState('');
  const mcpUrl = `${window.location.origin}/mcp`;

  const generate = async () => setToken((await api('/api/me/mcp-token', { method: 'POST' })).token);
  const copy = (label, text) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(''), 1500);
  };

  const t = token || '<your-token>';
  const claudeConfig = JSON.stringify(
    { mcpServers: { twiggy: { command: 'npx', args: ['-y', 'mcp-remote', mcpUrl, '--header', `Authorization: Bearer ${t}`] } } },
    null,
    2,
  );
  const cursorConfig = JSON.stringify({ mcpServers: { twiggy: { url: mcpUrl, headers: { Authorization: `Bearer ${t}` } } } }, null, 2);

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-bold">Connect any AI assistant (MCP)</h2>
      <p className="text-sm text-stone-600">
        Order from Claude, Cursor or any MCP client using the same tools Genie uses. Your diet, allergens and the
        confirmation step are enforced by the server, whichever assistant you use.
      </p>
      <Field label="MCP endpoint (Streamable HTTP)">
        <div className="flex gap-2">
          <input readOnly className={inputCls} value={mcpUrl} />
          <Button type="button" variant="ghost" onClick={() => copy('url', mcpUrl)}>{copied === 'url' ? '✓' : 'Copy'}</Button>
        </div>
      </Field>
      <div>
        <Button type="button" onClick={generate}>{token ? 'Generate a new token' : 'Generate access token'}</Button>
        {token && (
          <div className="mt-2 flex gap-2">
            <input readOnly className={`${inputCls} font-mono text-xs`} value={token} />
            <Button type="button" variant="ghost" onClick={() => copy('token', token)}>{copied === 'token' ? '✓' : 'Copy'}</Button>
          </div>
        )}
        <p className="mt-1 text-xs text-stone-500">Valid for 60 days. Treat it like a password.</p>
      </div>
      <Snippet title="Claude Desktop (claude_desktop_config.json)" code={claudeConfig} onCopy={() => copy('claude', claudeConfig)} copied={copied === 'claude'} />
      <Snippet title="Cursor (.cursor/mcp.json)" code={cursorConfig} onCopy={() => copy('cursor', cursorConfig)} copied={copied === 'cursor'} />
      <p className="text-xs text-stone-500">
        MCP Inspector: <code>npx @modelcontextprotocol/inspector</code> → Transport “Streamable HTTP”, URL above, header
        <code> Authorization: Bearer &lt;token&gt;</code>.
      </p>
    </div>
  );
}

function Snippet({ title, code, onCopy, copied }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium text-stone-700">{title}</span>
        <button type="button" onClick={onCopy} className="text-xs font-medium text-brand-700">{copied ? 'Copied ✓' : 'Copy'}</button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-stone-900 p-3 text-[11px] text-stone-100">{code}</pre>
    </div>
  );
}
