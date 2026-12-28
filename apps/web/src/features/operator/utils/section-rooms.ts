import {readKnownSizes, saveKnownSize} from '@/utils/known-sizes';
import {textSizeNow} from '@/utils/text-size';

export type SectionPart = 'returning' | 'sources' | 'aiSpend' | 'banks' | 'speed';

const nameOf = (part: SectionPart) => `stats.${part}`;

export function knownRoom(part: SectionPart) {
  const size = readKnownSizes()[nameOf(part)];
  return size && size > 0 ? `${size}rem` : undefined;
}

export const rememberRoom = (part: SectionPart, height: number) =>
  saveKnownSize(nameOf(part), Math.ceil((height / textSizeNow()) * 10_000) / 10_000);
