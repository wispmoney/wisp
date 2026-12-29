import {ReactNode, useLayoutEffect, useState} from 'react';

import {useWide} from '@/components/core/use-wide';
import {Theme, ThemeContext} from '@/providers/theme-context';
import {readStorage, writeStorage} from '@/utils/storage';

type ThemeProviderProps = {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
};

export function ThemeProvider({
  children,
  defaultTheme = 'system',
  storageKey = 'vite-ui-theme',
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(
    () => (readStorage('local', storageKey) as Theme) || defaultTheme,
  );

  const isWide = useWide();

  useLayoutEffect(() => {
    const root = window.document.documentElement;

    root.classList.remove('light', 'dark');

    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';

      root.classList.add(systemTheme);
      return;
    }

    root.classList.add(theme);
  }, [theme]);

  useLayoutEffect(() => {
    const paper = getComputedStyle(document.documentElement).getPropertyValue('--color-paper');
    for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
      tag.content = paper.trim();
  }, [theme, isWide]);

  const value = {
    theme,
    setTheme: (theme: Theme) => {
      writeStorage('local', storageKey, theme);
      setTheme(theme);
    },
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
