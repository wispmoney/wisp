import {Clock, Repeat, StickyNote, Tag} from 'lucide-react';
import type {ReactNode} from 'react';

import {RowTooltip, Tooltip} from '@/components/core/tooltip';
import {cn} from '@/utils/cn';

import {isPendingBankTransaction} from '../utils/formatters';
import {PENDING_SIGN, RECURRING_SIGN, type Signed} from '../utils/spoken-signs';
import {TAG_COLOR_META} from '../utils/tag-color-meta';
import {TagLabel} from './tag-label';

const NoteText = ({children}: {children: string}) => (
  <span className='line-clamp-16 wrap-anywhere whitespace-pre-line'>{children}</span>
);

const TagLabels = ({tags}: Pick<Signed, 'tags'>) => (
  <span className='flex flex-wrap gap-1 py-0.5'>
    {tags.map((tag) => (
      <TagLabel key={tag.id} tag={tag} size='row' />
    ))}
  </span>
);

const SIGN =
  'flex h-lh min-w-0 items-center gap-1 text-ink-quiet [&_svg]:size-sign [&_svg]:shrink-0 [&_svg]:icon-stroke';

function Sign({kind, says, children}: {kind: string; says: ReactNode; children: ReactNode}) {
  return (
    <Tooltip label={says} side='bottom'>
      <span data-sign={kind} className={SIGN}>
        {children}
      </span>
    </Tooltip>
  );
}

export const NoteSign = () => (
  <span className={SIGN}>
    <StickyNote aria-hidden />
  </span>
);

export function SignedTitle({name, transaction}: {name: string; transaction: Signed}) {
  const {note, tags, recurring} = transaction;
  const pending = isPendingBankTransaction(transaction);
  const signs = [
    pending && PENDING_SIGN,
    recurring && RECURRING_SIGN,
    note && <NoteText>{note}</NoteText>,
    tags.length > 0 && <TagLabels tags={tags} />,
  ].filter(Boolean);
  return (
    <span className='flex min-w-0 items-center gap-1.5'>
      <span data-title-text className='min-w-0 truncate clip-room'>
        {name}
      </span>
      {pending && (
        <span aria-hidden className='flex shrink-0 text-detail'>
          <Sign kind='pending' says={PENDING_SIGN}>
            <Clock />
          </Sign>
        </span>
      )}
      {signs.length > 0 && (
        <RowTooltip
          label={
            <span className='grid gap-1.5'>
              {signs.map((sign, index) => (
                <span key={index}>{sign}</span>
              ))}
            </span>
          }
        />
      )}
    </span>
  );
}

export function RowSigns({
  transaction: {note, tags, recurring},
  tagsAs,
  children,
}: {
  transaction: Signed;
  tagsAs: 'label' | 'count';
  children?: ReactNode;
}) {
  const [first, ...rest] = tags;
  const more = tagsAs === 'label' ? rest.length : tags.length;
  return (
    <span className="grid min-w-0 overflow-hidden *:col-start-1 *:row-start-1 before:col-start-1 before:row-start-1 before:content-['\00a0'/'']">
      <span className='flex h-0 min-w-0 flex-wrap content-start'>
        <span className='flex max-w-full min-w-0 flex-wrap items-center'>
          {children && (
            <span className='flex max-w-max min-w-0 flex-1 basis-14 items-center'>{children}</span>
          )}
          {(note || first) && (
            <span
              aria-hidden
              className={cn('flex min-w-0 shrink-0 items-center gap-1.5', children && 'pl-1.75')}
            >
              {note && (
                <Sign kind='note' says={<NoteText>{note}</NoteText>}>
                  <StickyNote />
                </Sign>
              )}
              {first && (
                <Sign kind='tags' says={<TagLabels tags={tags} />}>
                  {tagsAs === 'label' ? (
                    <span className='flex max-w-row-tag min-w-0'>
                      <TagLabel tag={first} size='row' />
                    </span>
                  ) : (
                    <Tag className={cn('text-(--tag)', TAG_COLOR_META[first.color].className)} />
                  )}
                  {rest.length > 0 && (
                    <span className='text-tag-row tabular-nums'>
                      {tagsAs === 'label' && '+'}
                      {more}
                    </span>
                  )}
                </Sign>
              )}
            </span>
          )}
        </span>
        {recurring && (
          <span aria-hidden className={cn((children || note || first) && 'pl-1.5')}>
            <Sign kind='recurring' says={RECURRING_SIGN}>
              <Repeat />
            </Sign>
          </span>
        )}
      </span>
    </span>
  );
}
