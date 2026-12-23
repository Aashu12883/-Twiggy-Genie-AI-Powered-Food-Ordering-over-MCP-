import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    window.addEventListener('twiggy:logout', logout);
    if (getToken()) {
      api('/api/me')
        .then((d) => setUser(d.user))
        .catch(() => logout())
        .finally(() => setLoading(false));
    }
    return () => window.removeEventListener('twiggy:logout', logout);
  }, [logout]);

  const authenticate = async (path, body) => {
    const d = await api(path, { method: 'POST', body });
    setToken(d.token);
    setUser(d.user);
    return d.user;
  };

  const value = {
    user,
    loading,
    setUser,
    logout,
    login: (email, password) => authenticate('/api/auth/login', { email, password }),
    signup: (body) => authenticate('/api/auth/signup', body),
    loginDemo: () => authenticate('/api/auth/demo'),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
