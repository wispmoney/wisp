import {ChevronRight} from 'lucide-react';
import {Fragment, type ReactNode} from 'react';

import {Bone, LoadingLabel, SentenceBone, TextBone} from '@/components/shared/loading';

const MAX_ROWS = 14;

export function LoadingShape({label, children}: {label: string; children: ReactNode}) {
  return (
    <div
      role='status'
      className='animate-in delay-150 duration-150 fade-in-0 fill-mode-backwards motion-reduce:duration-0'
    >
      <LoadingLabel>{label}</LoadingLabel>
      {children}
    </div>
  );
}

export function ListBones({
  label,
  size = 0,
  empty,
  row = <RowBone />,
}: {
  label: string;
  size?: number;
  empty: string;
  row?: ReactNode;
}) {
  return (
    <LoadingShape label={label}>
      {size > 0 ? (
        <div aria-hidden='true'>
          {Array.from({length: Math.min(size, MAX_ROWS)}, (_, index) => (
            <Fragment key={index}>{row}</Fragment>
          ))}
        </div>
      ) : (
        <p className='py-3 text-body-small'>
          <SentenceBone>{empty}</SentenceBone>
        </p>
      )}
    </LoadingShape>
  );
}

export function RowBone({action, tag = false}: {action?: string; tag?: boolean}) {
  return (
    <div className='flex min-h-14 items-center gap-3 border-b border-border/60 py-2'>
      {!tag && <Bone className='size-9 shrink-0 rounded-full' />}
      <span className='min-w-0 flex-1'>
        <span className={tag ? 'mb-0.5 block text-tag-choice' : 'block text-body'}>
          <TextBone className='w-[9em]' />
        </span>
        <span className='block text-body-small'>
          <TextBone className='w-[7em]' />
        </span>
      </span>
      {action ? (
        <span className='flex h-7 shrink-0 items-center text-body-small max-sm:h-11 pointer-coarse:h-11'>
          <SentenceBone>{action}</SentenceBone>
        </span>
      ) : (
        <ChevronRight className='size-4 shrink-0 text-faint' />
      )}
    </div>
  );
}

export function ActionBone({children}: {children: string}) {
  return (
    <span className='flex h-7 items-center px-2 text-body-small max-sm:h-11 pointer-coarse:h-11'>
      <SentenceBone>{children}</SentenceBone>
    </span>
  );
}
