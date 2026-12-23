import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { useTheme } from './theme.js';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Chat from './pages/Chat.jsx';
import Explore from './pages/Explore.jsx';
import Orders from './pages/Orders.jsx';
import Profile from './pages/Profile.jsx';
import Landing from './pages/Landing.jsx';
import GroupPage from './pages/Group.jsx';
import JoinGroup from './pages/JoinGroup.jsx';

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-10 text-center text-stone-500">Loading…</div>;
  return user ? children : <Navigate to="/login" replace />;
}

/** "/" is the landing page for visitors and Genie chat once signed in. */
function Home() {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-10 text-center text-stone-500">Loading…</div>;
  return user ? <Chat /> : <Landing />;
}

const THEMES = [
  { value: 'light', icon: '☀️', label: 'Light theme' },
  { value: 'dark', icon: '🌙', label: 'Dark theme' },
  { value: 'system', icon: '💻', label: 'Follow system theme' },
];

function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-lg border border-stone-200 p-0.5">
      {THEMES.map((t) => (
        <button key={t.value} role="radio" aria-checked={theme === t.value} title={t.label} aria-label={t.label}
          onClick={() => setTheme(t.value)}
          className={`rounded-md px-1.5 py-0.5 text-xs ${theme === t.value ? 'bg-stone-100' : 'opacity-60 hover:opacity-100'}`}>
          {t.icon}
        </button>
      ))}
    </div>
  );
}

function Header() {
  const { user, logout } = useAuth();
  const link = ({ isActive }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap ${isActive ? 'bg-brand-50 text-brand-700' : 'text-stone-600 hover:bg-stone-100'}`;
  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
        <NavLink to="/" className="flex shrink-0 items-center gap-2 font-bold text-stone-900">
          <span className="text-2xl">🧞</span>
          <span className="hidden sm:inline">Twiggy <span className="text-brand-600">Genie</span></span>
        </NavLink>
        {user && (
          <nav className="flex items-center gap-1 overflow-x-auto">
            <NavLink to="/" end className={link}>Chat</NavLink>
            <NavLink to="/explore" className={link}>Explore</NavLink>
            <NavLink to="/orders" className={link}>Orders</NavLink>
            <NavLink to="/join" className={link}>Join group</NavLink>
            <NavLink to="/profile" className={link}>Profile & MCP</NavLink>
          </nav>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2 text-sm">
          <ThemeToggle />
          {user ? (
            <>
              <span className="hidden text-stone-500 lg:inline">
                {user.name || user.email} · {user.address.city} · {user.diet}
              </span>
              <button onClick={logout} className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100">Log out</button>
            </>
          ) : (
            <>
              <NavLink to="/join" className={link}>Join group</NavLink>
              <NavLink to="/login" className={link}>Log in</NavLink>
              <NavLink to="/signup" className={link}>Sign up</NavLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export default function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/g/:code" element={<GroupPage />} />
          <Route path="/join" element={<JoinGroup />} />
          <Route path="/" element={<Home />} />
          <Route path="/explore" element={<Protected><Explore /></Protected>} />
          <Route path="/orders" element={<Protected><Orders /></Protected>} />
          <Route path="/profile" element={<Protected><Profile /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
