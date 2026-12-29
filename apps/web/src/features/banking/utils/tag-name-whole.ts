import {isShown} from '@/utils/is-shown';

export function isTagNameWhole(signs: Element) {
  const name = [...signs.querySelectorAll('[data-tag-label] bdi')].find(isShown);
  const line = name?.closest('[data-sign]')?.getBoundingClientRect();
  if (!name || !line) return false;
  const {top, bottom} = name.getBoundingClientRect();
  return top < line.bottom && bottom > line.top && name.scrollWidth <= name.clientWidth;
}
