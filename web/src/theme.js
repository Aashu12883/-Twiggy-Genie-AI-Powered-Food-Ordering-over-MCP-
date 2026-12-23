// Light / Dark / System theme. The choice is stored in localStorage; index.html applies it before first
// paint (no flash), and this hook keeps it in sync when the user or the OS changes it.
import { useEffect, useState } from 'react';

const KEY = 'twiggy_theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function applyTheme(choice) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem(KEY) || 'system');

  useEffect(() => {
    localStorage.setItem(KEY, theme);
    applyTheme(theme);
    if (theme !== 'system') return undefined;
    const m = media();
    const onChange = () => applyTheme('system');
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [theme]);

  return [theme, setTheme];
}
