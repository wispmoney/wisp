import {folded} from '../../../web/src/utils/text-search.ts';

const spelling = (name: string) => folded(name).trim().replace(/\s+/g, ' ');

export const isLogoRemoved = (name: string, removed: readonly string[]) =>
  removed.some((other) => spelling(other) === spelling(name));

export const logoFile = (country: string, name: string) =>
  `${country}/${folded(name)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')}`;
