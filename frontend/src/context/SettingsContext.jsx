import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { errorMessage } from '../lib/api.js';
import { setLocale } from '../lib/format.js';

const SettingsContext = createContext(null);

/** Public business settings (name, logo, time zone, currency, policy…). */
export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState(null);

  const apply = useCallback((s) => {
    setLocale(s);
    setSettings((prev) => ({ ...(prev ?? {}), ...s }));
    if (s.businessName) document.title = `${s.businessName} – Appointments`;
  }, []);

  const reload = useCallback(async () => {
    try {
      setError(null);
      apply((await api.get('/settings')).data);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [apply]);

  useEffect(() => {
    reload();
  }, [reload]);

  const value = useMemo(() => ({ settings, error, reload, apply }), [settings, error, reload, apply]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);
