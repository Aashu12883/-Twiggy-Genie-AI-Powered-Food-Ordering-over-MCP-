import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Chat from './pages/Chat.jsx';
import Orders from './pages/Orders.jsx';
import Profile from './pages/Profile.jsx';

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-10 text-center text-stone-500">Loading…</div>;
  return user ? children : <Navigate to="/login" replace />;
}

function Header() {
  const { user, logout } = useAuth();
  const link = ({ isActive }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-stone-600 hover:bg-stone-100'}`;
  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
        <NavLink to="/" className="flex items-center gap-2 font-bold text-stone-900">
          <span className="text-2xl">🧞</span>
          <span>Twiggy <span className="text-brand-600">Genie</span></span>
        </NavLink>
        {user && (
          <nav className="flex items-center gap-1">
            <NavLink to="/" end className={link}>Chat</NavLink>
            <NavLink to="/orders" className={link}>Orders</NavLink>
            <NavLink to="/profile" className={link}>Profile & MCP</NavLink>
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3 text-sm">
          {user ? (
            <>
              <span className="hidden text-stone-500 sm:inline">
                {user.name || user.email} · {user.address.city} · {user.diet}
              </span>
              <button onClick={logout} className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100">Log out</button>
            </>
          ) : (
            <>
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
          <Route path="/" element={<Protected><Chat /></Protected>} />
          <Route path="/orders" element={<Protected><Orders /></Protected>} />
          <Route path="/profile" element={<Protected><Profile /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
