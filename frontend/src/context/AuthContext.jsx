import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { refreshSession, setAccessToken, setSessionLostHandler } from '../lib/api.js';

const AuthContext = createContext(null);

export const homePathFor = (role) =>
  role === 'ADMIN' ? '/admin' : role === 'EMPLOYEE' ? '/doctor' : role === 'CUSTOMER' ? '/my/appointments' : '/';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // true until we know whether the browser still has a valid session cookie
  const [initialising, setInitialising] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setSessionLostHandler(() => setUser(null));
    refreshSession()
      .then((session) => !cancelled && setUser(session.user))
      .catch(() => {}) // no session: stay signed out
      .finally(() => !cancelled && setInitialising(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const startSession = useCallback((session) => {
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const login = useCallback(async (credentials) => startSession((await api.post('/auth/login', credentials)).data), [startSession]);
  const register = useCallback(async (form) => startSession((await api.post('/auth/register', form)).data), [startSession]);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      initialising,
      isAdmin: user?.role === 'ADMIN',
      isDoctor: user?.role === 'EMPLOYEE',
      isPatient: user?.role === 'CUSTOMER',
      login,
      register,
      logout,
      setUser,
    }),
    [user, initialising, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
