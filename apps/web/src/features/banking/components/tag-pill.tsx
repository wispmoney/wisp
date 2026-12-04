import type {Tag} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {TAG_COLOR_META} from '../utils/tag-color-meta';

/** A tag's colour as a round dot. */
export function TagDot({color, className}: {color: Tag['color']; className?: string}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'size-2 shrink-0 rounded-full bg-(--tag)',
        TAG_COLOR_META[color].className,
        className,
      )}
    />
  );
}

/** A tag's dot and name as a list option's label. `wrap` keeps a long name whole, as dialog selection rows do. */
export function TagLabel({tag, wrap = false}: {tag: Pick<Tag, 'name' | 'color'>; wrap?: boolean}) {
  return (
    <>
      <TagDot color={tag.color} />
      <span className={cn('min-w-0 flex-1', wrap ? 'wrap-anywhere' : 'truncate')}>{tag.name}</span>
    </>
  );
}

/**
 * A tag's name on a wash of its colour, after its dot. `row` sits in a line of text; `field` is control-sized and takes
 * an action, such as a remove button, as its children.
 */
export function TagPill({
  tag,
  size = 'row',
  more = 0,
  className,
  children,
}: {
  tag: Pick<Tag, 'name' | 'color'>;
  size?: 'row' | 'field';
  /** How many more tags the row has, shown after the name. */
  more?: number;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full min-w-0 items-center rounded-full tag-wash text-foreground',
        TAG_COLOR_META[tag.color].className,
        size === 'row'
          ? 'h-4.5 max-w-32 gap-1 px-1.5 text-caption'
          : 'h-8 gap-1.5 pl-2.5 text-body-small max-sm:h-11 pointer-coarse:h-11',
        size === 'field' && (children ? 'pr-1' : 'pr-2.5'),
        className,
      )}
    >
      <TagDot color={tag.color} className={size === 'row' ? 'size-1.5' : 'size-2'} />
      <span className='truncate' title={size === 'field' ? tag.name : undefined}>
        {tag.name}
      </span>
      {more > 0 && <span className='shrink-0 numeric'>+{more}</span>}
      {children}
    </span>
  );
}
