import {Clock, Repeat, StickyNote, Tag} from 'lucide-react';
import type {ReactNode} from 'react';

import {RowTooltip, Tooltip} from '@/components/core/tooltip';
import {cn} from '@/utils/cn';

import {isPendingBankTransaction} from '../utils/formatters';
import {PENDING_SIGN, RECURRING_SIGN, type Signed} from '../utils/spoken-signs';
import {TAG_COLOR_META} from '../utils/tag-color-meta';
import {isTagNameWhole} from '../utils/tag-name-whole';
import {TagLabel} from './tag-label';

const NoteText = ({children}: {children: string}) => (
  <span className='line-clamp-16 wrap-anywhere whitespace-pre-line'>{children}</span>
);

export const TagLabels = ({tags}: Pick<Signed, 'tags'>) => (
  <span className='flex flex-wrap gap-x-3 gap-y-0.5'>
    {tags.map((tag) => (
      <TagLabel key={tag.id} tag={tag} />
    ))}
  </span>
);

const addsToTags = (tags: Signed['tags']) => (shown: Element) =>
  tags.length > 1 || !isTagNameWhole(shown);

const SIGN =
  'flex h-lh shrink-0 items-center gap-1 text-ink-quiet [&_svg]:size-sign [&_svg]:shrink-0 [&_svg]:icon-stroke';

function Sign({
  kind,
  says,
  addsTo,
  children,
}: {
  kind: string;
  says: ReactNode;
  addsTo?: (shown: Element) => boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip label={says} addsTo={addsTo} side='bottom'>
      <span aria-hidden data-sign={kind} className={SIGN}>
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
    note && <NoteText key='note'>{note}</NoteText>,
    tags.length > 0 && <TagLabels key='tags' tags={tags} />,
  ].filter(Boolean);
  return (
    <span className='flex min-w-0 items-center gap-1.5'>
      <span data-title-text className='min-w-0 truncate clip-room'>
        {name}
      </span>
      {pending && (
        <span className='flex shrink-0 text-detail'>
          <Sign kind='pending' says={PENDING_SIGN}>
            <Clock />
          </Sign>
        </span>
      )}
      {signs.length > 0 && (
        <RowTooltip
          addsTo={signs.length === 1 && tags.length > 0 ? addsToTags(tags) : undefined}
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

export const FitsOrGone = ({children}: {children: ReactNode}) => (
  <span className="flex h-lh max-w-max min-w-0 flex-1 basis-0 flex-wrap overflow-hidden before:h-lh before:content-['']">
    {children}
  </span>
);

function FirstTagName({tags}: Pick<Signed, 'tags'>) {
  const [first, ...rest] = tags;
  if (!first) return null;
  return (
    <span className='flex h-lh min-w-0 flex-wrap content-end overflow-hidden'>
      <span
        className={cn(
          'flex h-lh max-w-max min-w-0 takes-room-first items-center gap-1',
          rest.length > 0 ? 'basis-21' : 'basis-15',
        )}
      >
        <span className='flex max-w-row-tag min-w-0'>
          <TagLabel tag={first} size='row' />
        </span>
        {rest.length > 0 && (
          <span className='shrink-0 text-tag-row tabular-nums'>+{rest.length}</span>
        )}
      </span>
      <span className='flex w-0 grow'>
        <FitsOrGone>
          <TagCount tags={tags} />
        </FitsOrGone>
      </span>
    </span>
  );
}

function TagCount({tags}: Pick<Signed, 'tags'>) {
  const [first] = tags;
  if (!first) return null;
  return (
    <span className='flex h-lh shrink-0 items-center gap-1'>
      <Tag className={cn('text-(--tag)', TAG_COLOR_META[first.color].className)} />
      {tags.length > 1 && <span className='text-tag-row tabular-nums'>{tags.length}</span>}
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
  const hasTags = tags.length > 0;
  return (
    <span className="grid min-w-0 overflow-hidden *:col-start-1 *:row-start-1 before:col-start-1 before:row-start-1 before:content-['\00a0'/'']">
      <span className='flex h-0 min-w-0 flex-wrap content-start'>
        <span className="flex max-w-full min-w-0 flex-wrap items-center before:h-lh before:content-['']">
          {children}
          {note && (
            <span className={cn('shrink-0', children && 'pl-1.75')}>
              <Sign kind='note' says={<NoteText>{note}</NoteText>}>
                <StickyNote />
              </Sign>
            </span>
          )}
          {hasTags && (
            <span
              className={cn(
                tagsAs === 'label' ? 'max-w-max min-w-0 flex-1 basis-0' : 'shrink-0',
                note ? 'pl-1.5' : children && 'pl-1.75',
              )}
            >
              <Sign kind='tags' says={<TagLabels tags={tags} />} addsTo={addsToTags(tags)}>
                {tagsAs === 'label' ? <FirstTagName tags={tags} /> : <TagCount tags={tags} />}
              </Sign>
            </span>
          )}
        </span>
        {recurring && (
          <span className={cn((children || note || hasTags) && 'pl-1.5')}>
            <Sign kind='recurring' says={RECURRING_SIGN}>
              <Repeat />
            </Sign>
          </span>
        )}
      </span>
    </span>
  );
}
