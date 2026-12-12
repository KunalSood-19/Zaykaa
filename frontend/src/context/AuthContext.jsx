import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import {
  getToken,
  getUser,
  onAuthChange,
  clearSession,
} from '../lib/session.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getToken());
  const [user, setUser] = useState(() => getUser());

  useEffect(
    () =>
      onAuthChange((state) => {
        setToken(state.token);
        setUser(state.user);
      }),
    []
  );

  useEffect(() => {
    const expire = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener('zaykaa:session-expired', expire);
    return () => window.removeEventListener('zaykaa:session-expired', expire);
  }, []);

  const value = useMemo(
    () => ({
      token,
      user,
      role: user?.role || null,
      isAuthenticated: Boolean(token),
      async login(credentials) {
        const result = await api.login(credentials);
        return result?.data?.user || result?.user || null;
      },
      async register(payload) {
        const result = await api.register(payload);
        return result?.data?.user || result?.user || null;
      },
      logout() {
        api.logout();
        setToken(null);
        setUser(null);
      },
      clearSession,
    }),
    [token, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

// Context: Provides global authenticated user identity, role privileges, and logout triggers.

// End of AuthContext.jsx
