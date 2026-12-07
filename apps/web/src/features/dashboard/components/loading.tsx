import {cn} from '@/utils/cn';

/**
 * A placeholder for text still loading, inside the element the text will fill. That element keeps its own font
 * size and line height, so the line is as tall as it will be with the text in it.
 */
export function TextBone({className}: {className?: string}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'inline-block h-[0.75em] animate-pulse bg-muted align-middle motion-reduce:animate-none',
        className,
      )}
    />
  );
}

export function Bone({className}: {className?: string}) {
  return (
    <span
      aria-hidden='true'
      className={cn('block animate-pulse bg-muted motion-reduce:animate-none', className)}
    />
  );
}

export function TileRowsSkeleton({
  count,
  tile = true,
  ledger = false,
  className,
}: {
  count: number;
  tile?: boolean;
  /**
   * The Transactions list's row, inside the list's container: the row's hairline sits outside its height, and from
   * 42rem of list width it is one 44px line with a 24px tile.
   */
  ledger?: boolean;
  className?: string;
}) {
  const box = cn(
    'grid min-h-15 items-center gap-3 px-3 py-2',
    ledger && '@2xl:min-h-11 @2xl:py-1',
    className,
    tile ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]',
  );
  const bones = (
    <>
      {tile && <Bone className={cn('size-9 rounded-full', ledger && '@2xl:size-6')} />}
      <span className='min-w-0'>
        <span className='block text-body'>
          <TextBone className='w-[9em]' />
        </span>
        <span className={cn('block text-body-small', ledger && '@2xl:hidden')}>
          <TextBone className='w-[6em]' />
        </span>
      </span>
      <span className='text-body'>
        <TextBone className='w-[4em]' />
      </span>
    </>
  );
  return Array.from({length: count}, (_, index) =>
    ledger ? (
      <li key={index} aria-hidden='true'>
        <span className={box}>{bones}</span>
      </li>
    ) : (
      <li key={index} aria-hidden='true' className={box}>
        {bones}
      </li>
    ),
  );
}

/** A loading section's one accessible label; its placeholders are hidden from screen readers. */
export function LoadingLabel({children = 'Loading'}: {children?: string}) {
  return <span className='sr-only'>{children}</span>;
}
