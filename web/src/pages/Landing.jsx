// Lightweight landing page for signed-out visitors: what Genie does, a one-click demo, and how to
// connect an AI assistant over MCP. No images or animations so it loads instantly on the free host.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Button, ErrorNote } from '../components/ui.jsx';

const FEATURES = [
  { icon: '🛡️', title: 'Safe by default', text: 'Every dish is checked against your diet and allergens in code, not just in the prompt.' },
  { icon: '✅', title: 'Nothing without your yes', text: 'Genie shows a priced preview first. Orders need a one-time confirmation id from that preview.' },
  { icon: '🔌', title: 'Works in your assistant', text: 'Same tools over MCP in Claude Desktop, Cursor or any MCP client, with the same guardrails.' },
  { icon: '🎙️', title: 'Voice and Hinglish', text: '"Kuch spicy bhejo 300 ke andar" works. Speak your order and hear the reply.' },
  { icon: '👥', title: 'Group orders', text: 'Share a link; friends add their own dishes, each checked for their allergens.' },
  { icon: '⏰', title: 'Schedule for later', text: '"Lunch kal 1 baje" books a delivery slot when the restaurant is open.' },
  { icon: '🌦️', title: 'Weather and time aware', text: 'Raining? Something hot. A hot afternoon? Something light. Suggestions follow the live weather in your city and the time of day.' },
  { icon: '🛵', title: 'Live tracking', text: 'Placed → preparing → out for delivery, pushed into the chat as it happens. Cancel while it is still early.' },
];

export default function Landing() {
  const { loginDemo } = useAuth();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const origin = window.location.origin;

  const tryDemo = async () => {
    setBusy(true);
    setError('');
    try {
      await loginDemo();
      nav('/');
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:py-16">
      <section className="text-center">
        <p className="mb-3 inline-block rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">Food ordering over MCP</p>
        <h1 className="mx-auto max-w-2xl text-3xl font-bold tracking-tight text-stone-900 sm:text-5xl">
          Tell Genie what you’re craving. <span className="text-brand-600">It handles the rest.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-stone-600">
          Search 120 restaurants across 6 cities, build a cart, preview and track your order in plain language,
          from this site or from any AI assistant that speaks MCP.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={tryDemo} disabled={busy} className="px-5 py-2.5">{busy ? 'Starting…' : 'Try the demo, no signup'}</Button>
          <Link to="/signup" className="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">Create account</Link>
          <Link to="/login" className="rounded-lg px-5 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100">Log in</Link>
          <Link to="/join" className="rounded-lg px-5 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100">👥 Have an invite code?</Link>
        </div>
        <div className="mx-auto mt-3 max-w-sm"><ErrorNote error={error} /></div>
        <p className="mt-3 text-xs text-stone-500">The demo signs you in as a fresh guest: vegetarian, no peanuts, Bengaluru, ₹500 budget.</p>
      </section>

      <section className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Features">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="text-2xl" aria-hidden>{f.icon}</div>
            <h2 className="mt-2 font-semibold text-stone-900">{f.title}</h2>
            <p className="mt-1 text-sm text-stone-600">{f.text}</p>
          </div>
        ))}
      </section>

      <section className="mt-14 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-stone-900">Connect your assistant</h2>
        <p className="mt-1 text-sm text-stone-600">
          The MCP endpoint is <code className="rounded bg-stone-100 px-1.5 py-0.5 text-stone-800">{origin}/mcp</code> (Streamable HTTP, bearer token).
          Get a token for a test profile:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-stone-100 p-3 text-xs text-stone-800">{`curl -X POST ${origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`}</pre>
        <p className="mt-3 text-sm text-stone-600">
          Then add <code className="rounded bg-stone-100 px-1.5 py-0.5 text-stone-800">Authorization: Bearer &lt;token&gt;</code> in
          your client. Signed-in users get ready-made Claude Desktop and Cursor snippets on the Profile page.
        </p>
      </section>
    </div>
  );
}
