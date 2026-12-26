import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'stats';

const FIRST = {
  returning: 180,
  sources: 210,
  aiSpend: 250,
  banks: 450,
  speed: 190,
};
export type SectionPart = keyof typeof FIRST;

export const roomOf = (part: SectionPart) => readRowCounts(PAGE, FIRST)[part];

export const rememberRoom = (part: SectionPart, height: number) =>
  rememberRowCounts(PAGE, {[part]: Math.round(height)});
