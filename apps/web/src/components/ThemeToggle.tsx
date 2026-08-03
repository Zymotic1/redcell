import { useState } from 'react';
import { getTheme, toggleTheme, type Theme } from '../lib/theme.ts';

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => getTheme());
  return (
    <button
      className="iconbtn"
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      title="Toggle theme"
      onClick={() => setTheme(toggleTheme())}
    >
      {theme === 'dark' ? '☾' : '☀'}
    </button>
  );
}
