import {lineFit} from '@/components/core/line-fit';

const copy = document.querySelector<HTMLElement>('h1 [data-line-fit]')!;
const words = copy.nextElementSibling as HTMLElement;

const sizes = new ResizeObserver(() => {
  const {scale} = lineFit(copy);
  words.style.fontSize = scale < 1 ? `${scale}em` : '';
  words.style.whiteSpace = scale < 1 ? 'nowrap' : '';
});
sizes.observe(copy);
sizes.observe(copy.firstElementChild!);
