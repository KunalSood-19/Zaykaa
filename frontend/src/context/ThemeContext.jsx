import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  applyTheme,
  getStoredTheme,
  persistTheme,
  resolveThemePreference,
} from '../lib/theme.js';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => getStoredTheme());

  useEffect(() => {
    applyTheme(theme);
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const onChange = () => {
      if (theme === 'system') applyTheme('system');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

  const value = useMemo(
    () => ({
      theme,
      activeTheme: resolveThemePreference(
        theme,
        Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
      ),
      setTheme(next) {
        persistTheme(next);
        setThemeState(next);
      },
      toggleTheme() {
        const active =
          document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        const next = active === 'dark' ? 'light' : 'dark';
        persistTheme(next);
        setThemeState(next);
      },
    }),
    [theme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}

// Theme Context: Exposes current active theme and toggle action across portal views.

// End of ThemeContext.jsx
