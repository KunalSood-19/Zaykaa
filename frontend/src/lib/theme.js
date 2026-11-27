/**
 * @file theme.js
 * @description UI theme switcher supporting Gold Leaf and Midnight themes with localStorage persistence.
 */
const THEME_KEY = 'zaykaa_theme';

export function getStoredTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || 'light';
  } catch {
    return 'light';
  }
}

export function getSystemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Resolves a stored preference (light/dark/system) against the OS theme. */
export function resolveThemePreference(preference, systemDark) {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemDark ? 'dark' : 'light';
}

export function applyTheme(theme) {
  const effective = resolveThemePreference(theme, getSystemTheme() === 'dark');
  document.documentElement.setAttribute('data-theme', effective);
  document.documentElement.dataset.themePreference = theme;
  return effective;
}

export function persistTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // storage can be unavailable
  }
  return applyTheme(theme);
}

export { THEME_KEY };

// Theme: Manages light/dark color scheme state and synchronizes with document root classes.
