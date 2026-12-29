import {createContext} from 'react';

export type Theme = 'system' | 'dark' | 'light';

type ThemeContextState = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

const initialState: ThemeContextState = {
  theme: 'system',
  setTheme: () => null,
};

export const ThemeContext = createContext<ThemeContextState>(initialState);
