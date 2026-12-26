import {sharesOf} from '@/utils/shares-of';

export type SharePart = {key: string; size: number; tone?: `var(--color-${string})`};

const clippedTo = (from: number, to: number) =>
  `inset(0 ${(1 - to) * 100}% 0 calc(${from * 100}% + ${from > 0 ? 'var(--spacing-share-gap)' : '0px'}))`;

export function ShareBar({parts, filled}: {parts: SharePart[]; filled: number}) {
  const sizes = parts.map(({size}) => Math.max(0, size));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const shares = sharesOf(sizes, total > 0 ? Math.min(1, Math.max(0, filled)) : 0);
  const endOf = (index: number) => shares.slice(0, index + 1).reduce((sum, one) => sum + one, 0);
  return (
    <div aria-hidden className='relative h-share-bar overflow-hidden rounded-full bg-surface'>
      {parts.map(({key, tone = 'var(--color-ink-quiet)'}, index) => (
        <i
          key={key}
          data-share={key}
          className='absolute inset-0 transition-[clip-path] duration-change ease-settle'
          style={{clipPath: clippedTo(endOf(index - 1), endOf(index)), backgroundColor: tone}}
        />
      ))}
    </div>
  );
}
