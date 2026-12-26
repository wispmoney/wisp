import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'stats';

const FIRST = {
  returning: 195,
  sources: 215,
  aiSpend: 270,
  banks: 495,
  speed: 190,
};
export type SectionPart = keyof typeof FIRST;

const USUAL_TEXT = 16;
const textSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

export const roomOf = (part: SectionPart) => `${readRowCounts(PAGE, FIRST)[part] / USUAL_TEXT}rem`;

export const rememberRoom = (part: SectionPart, height: number) =>
  rememberRowCounts(PAGE, {[part]: Math.ceil((height * USUAL_TEXT) / textSize())});
