import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../services/index.js';
import { TOKEN_KEY } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(Boolean(sessionStorage.getItem(TOKEN_KEY)));

  const clearSession = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setBooting(false);
  }, []);

  const persistAuth = useCallback((data) => {
    sessionStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
    setBooting(false);
  }, []);

  const login = useCallback(async (email, password) => {
    const response = await authApi.login({ email, password });
    persistAuth(response.data.data);
    return response.data.data.user;
  }, [persistAuth]);

  const register = useCallback(async (payload) => {
    const response = await authApi.register(payload);
    persistAuth(response.data.data);
    return response.data.data.user;
  }, [persistAuth]);

  const refreshUser = useCallback(async () => {
    try {
      const response = await authApi.me();
      setUser(response.data.data.user);
      return response.data.data.user;
    } catch {
      clearSession();
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    const onUnauthorized = () => clearSession();
    window.addEventListener('govia:unauthorized', onUnauthorized);
    return () => window.removeEventListener('govia:unauthorized', onUnauthorized);
  }, [clearSession]);

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setBooting(false);
      return undefined;
    }
    setBooting(true);
    authApi.me()
      .then((response) => {
        if (!cancelled) setUser(response.data.data.user);
      })
      .catch(() => {
        if (!cancelled) clearSession();
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const value = useMemo(() => ({
    user,
    token,
    booting,
    isAuthenticated: Boolean(user && token),
    login,
    register,
    logout: clearSession,
    refreshUser,
  }), [user, token, booting, login, register, clearSession, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
