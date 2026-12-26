import {readKnownSizes, saveKnownSize} from '@/utils/known-sizes';

export type SectionPart = 'returning' | 'sources' | 'aiSpend' | 'banks' | 'speed';

const nameOf = (part: SectionPart) => `stats.${part}`;
const textSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

export function knownRoom(part: SectionPart) {
  const size = readKnownSizes()[nameOf(part)];
  return size > 0 ? `${size}rem` : undefined;
}

export const rememberRoom = (part: SectionPart, height: number) =>
  saveKnownSize(nameOf(part), Math.ceil((height / textSize()) * 10_000) / 10_000);
