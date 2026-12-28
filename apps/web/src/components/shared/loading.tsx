import {cn} from '@/utils/cn';

export function TextBone({className}: {className?: string}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'inline-block h-[0.75em] max-w-full outline-word animate-pulse bg-muted align-middle motion-reduce:animate-none',
        className,
      )}
    />
  );
}

export function SentenceBone({children}: {children: string}) {
  return (
    <span
      aria-hidden='true'
      className='animate-pulse text-transparent line-through decoration-muted decoration-10 select-none motion-reduce:animate-none'
    >
      {children}
    </span>
  );
}

export function Bone({className}: {className?: string}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'block outline-shape animate-pulse bg-muted motion-reduce:animate-none',
        className,
      )}
    />
  );
}

export function TileRowsSkeleton({count, tile = true}: {count: number; tile?: boolean}) {
  return Array.from({length: count}, (_, index) => (
    <li
      key={index}
      aria-hidden='true'
      className={cn(
        'grid min-h-15 items-center gap-3 px-3 py-2',
        tile ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]',
      )}
    >
      {tile && <Bone className='size-9 rounded-full' />}
      <span className='min-w-0'>
        <span className='block text-body'>
          <TextBone className='w-[9em]' />
        </span>
        <span className='block text-body-small'>
          <TextBone className='w-[6em]' />
        </span>
      </span>
      <span className='text-body'>
        <TextBone className='w-[4em]' />
      </span>
    </li>
  ));
}

export function LoadingLabel({children = 'Loading'}: {children?: string}) {
  return <span className='sr-only'>{children}</span>;
}
