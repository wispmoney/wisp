import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';
import {textSizeNow} from '@/utils/text-size';

const PART = 'own-banks';
const NONE = {rows: 0, height: 0, width: 0, textSize: 0};

export const readOwnBanksRoom = () => readRowCounts(PART, NONE);

export function rememberOwnBanksRoom(rows: number, element: HTMLElement) {
  const {width, height} = element.getBoundingClientRect();
  rememberRowCounts(PART, {rows, height, width: Math.round(width), textSize: textSizeNow()});
}

export const heightLaidOutAs = (
  saved: typeof NONE,
  {rows, width}: Pick<typeof NONE, 'rows' | 'width'>,
) =>
  saved.rows === rows && saved.width === width && saved.textSize === textSizeNow()
    ? saved.height
    : undefined;
