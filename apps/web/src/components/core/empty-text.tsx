import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export type EmptyWords = {title: string; detail?: ReactNode; step?: ReactNode};

type Size = 'page' | 'section';

const LOOK: Record<Size, {place?: string; title: string; detail: string}> = {
  page: {title: 'pt-heading-top font-display text-heading', detail: 'mt-1.5 text-copy'},
  section: {place: 'pb-3', title: 'text-copy', detail: 'mt-1 text-detail'},
};

export function EmptyText({title, detail, step, size = 'section'}: EmptyWords & {size?: Size}) {
  return (
    <div role='status' className={cn('flex flex-col items-start pt-2 font-text', LOOK[size].place)}>
      <p className={cn('text-balance wrap-anywhere text-ink', LOOK[size].title)}>{title}</p>
      {detail && (
        <p className={cn('text-balance wrap-anywhere text-ink-quiet', LOOK[size].detail)}>
          {detail}
        </p>
      )}
      {step}
    </div>
  );
}
