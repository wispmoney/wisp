import type {Linter} from 'eslint';

export const PART_IMPORTS: Record<string, string[]>;
export const MAY_SCROLL_BY_THEMSELVES: Record<string, string[]>;
export const NO_PAGE_LOAD_SYNTAX: {selector: string; message: string}[];
export const THEME_SYNTAX: {selector: string; message: string}[];
declare const config: Linter.Config[];
export default config;
