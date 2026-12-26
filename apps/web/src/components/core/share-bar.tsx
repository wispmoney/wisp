import {cn} from '@/utils/cn';

export type SharePart = {key: string; size: number; tone?: `var(--color-${string})`};

const LAYER = 'absolute inset-0 transition-transform duration-change ease-settle';
const startingAt = (share: number) => ({transform: `translateX(${share * 100}%)`});

export function ShareBar({parts, filled}: {parts: SharePart[]; filled: number}) {
  const sizes = parts.map(({size}) => Math.max(0, size));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const share = total > 0 ? Math.min(1, Math.max(0, filled)) : 0;
  const before = (index: number) => sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
  const startOf = (index: number) => (total > 0 ? (before(index) / total) * share : 0);
  return (
    <div aria-hidden className='relative h-share-bar overflow-hidden rounded-full bg-surface'>
      {parts.map(({key, tone = 'var(--color-ink-quiet)'}, index) => (
        <i
          key={key}
          data-share={key}
          className={cn(LAYER, before(index) > 0 && 'border-l-2 border-paper bg-clip-padding')}
          style={{...startingAt(startOf(index)), backgroundColor: tone}}
        />
      ))}
      <i data-share-rest='' className={cn(LAYER, 'bg-surface')} style={startingAt(share)} />
    </div>
  );
}
