import {X} from 'lucide-react';
import type {ComponentProps, MouseEvent} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';

type FilterChipProps = Omit<ComponentProps<'span'>, 'children'> & {
  label: string;
  spoken?: string;
  name: string;
  openerName?: string;
  onEdit?: (event: MouseEvent<HTMLButtonElement>) => void;
  isWhole?: boolean;
  isWaiting?: boolean;
  onRemove: () => void;
};

const PART = 'focus-inside hit-area press min-h-chip rounded-chip outline-none';

export function FilterChip({
  label,
  spoken = label,
  name,
  openerName,
  onEdit,
  isWhole = false,
  isWaiting = false,
  onRemove,
  className,
  ...props
}: FilterChipProps) {
  return (
    <span
      data-filter-chip
      className={cn(
        'flex max-w-full rounded-chip border-y-4 border-transparent bg-tint bg-clip-padding font-text text-chip text-action in-[.chip-line]:shrink-0',
        'forced-colors:relative forced-colors:border-[Canvas] forced-colors:before:pointer-events-none forced-colors:before:absolute forced-colors:before:inset-0 forced-colors:before:rounded-chip forced-colors:before:border forced-colors:before:border-forced-edge',
        onEdit && !isWhole
          ? 'in-[.chip-line]:max-wide:max-w-chip-in-line'
          : 'in-[.chip-line]:max-wide:max-w-none',
        className,
      )}
      {...props}
    >
      {onEdit ? (
        <button
          type='button'
          aria-haspopup='dialog'
          data-report-opener={openerName}
          aria-label={`${label}, edit ${name}`}
          aria-description={spoken === label ? undefined : spoken}
          onClick={onEdit}
          className={cn(
            PART,
            '-my-1 min-w-0 py-1.5 pl-3.5 text-center text-balance wrap-anywhere underline-offset-3 pointer-fine:hover:underline',
          )}
        >
          <span
            className={cn(
              'block',
              isWhole
                ? 'in-[.chip-line]:max-wide:whitespace-nowrap'
                : 'in-[.chip-line]:max-wide:truncate',
            )}
          >
            {label}
          </span>
        </button>
      ) : (
        <span className='-my-1 flex min-h-chip items-center py-1.5 pl-3.5 wrap-anywhere in-[.chip-line]:max-wide:whitespace-nowrap'>
          {isWaiting ? <WordBone className='w-32' /> : label}
        </span>
      )}
      <button
        type='button'
        aria-label={`Remove ${name}, ${spoken}`}
        onClick={onRemove}
        className={cn(
          PART,
          '-my-1 grid min-w-touch flex-none place-items-center [&_svg]:size-chip-glyph [&_svg]:icon-stroke',
          'pointer-fine:hover:[&_svg]:rounded-full pointer-fine:hover:[&_svg]:bg-row-hover pointer-fine:hover:[&_svg]:text-ink pointer-fine:hover:[&_svg]:ring-3 pointer-fine:hover:[&_svg]:ring-row-hover',
        )}
      >
        <X aria-hidden />
      </button>
    </span>
  );
}
