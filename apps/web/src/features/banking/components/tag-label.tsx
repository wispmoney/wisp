import type {Tag} from '@wisp/contracts';

import {useInTooltip} from '@/hooks/use-in-tooltip';
import {cn} from '@/utils/cn';

import {TAG_COLOR_META} from '../utils/tag-color-meta';

const SIZES = {
  row: {label: 'px-1.25 text-tag-row', dot: 'mr-1.25 size-1.5'},
  details: {label: 'px-1.75 text-tag', dot: 'mr-1.25 size-1.5'},
  choice: {label: 'px-2.25 text-tag-choice', dot: 'mr-1.5 size-2'},
} as const;

function PlainTag({name, color}: Pick<Tag, 'name' | 'color'>) {
  return (
    <span data-tag-label className='flex min-w-0 gap-1.25'>
      <span className={cn('flex h-lh shrink-0 items-center', TAG_COLOR_META[color].className)}>
        <span aria-hidden data-tag-dot className='size-1.5 rounded-full bg-(--tag)' />
      </span>
      <bdi className='min-w-0 wrap-anywhere'>{name}</bdi>
    </span>
  );
}

export function TagLabel({
  tag: {name, color},
  size = 'details',
}: {
  tag: Pick<Tag, 'name' | 'color'>;
  size?: keyof typeof SIZES;
}) {
  const isInTooltip = useInTooltip();
  if (isInTooltip) return <PlainTag name={name} color={color} />;
  const {label, dot} = SIZES[size];
  return (
    <span
      data-tag-label
      className={cn(
        'inline-flex max-w-full min-w-0 items-center rounded-tag bg-label-ground align-top font-text whitespace-nowrap text-ink-soft',
        label,
      )}
    >
      <span
        aria-hidden
        className={cn('shrink-0 rounded-full bg-(--tag)', TAG_COLOR_META[color].className, dot)}
      />
      <bdi className='min-w-0 truncate'>{name}</bdi>
    </span>
  );
}
