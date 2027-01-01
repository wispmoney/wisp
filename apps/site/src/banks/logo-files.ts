import {folded} from '../../../web/src/utils/text-search.ts';
import {isSameName} from './bank-names.ts';

export const isLogoRemoved = (name: string, removed: readonly string[]) =>
  removed.some((other) => isSameName(other, name));

export const fileName = (name: string) =>
  folded(name)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

export const logoFile = (country: string, name: string) => `${country}/${fileName(name)}`;
