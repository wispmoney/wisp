import {createContext} from 'react';

export const themes = ['system', 'dark', 'light'] as const;
export type Theme = (typeof themes)[number];

type ThemeContextState = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

const initialState: ThemeContextState = {
  theme: 'system',
  setTheme: () => null,
};

export const ThemeContext = createContext<ThemeContextState>(initialState);
