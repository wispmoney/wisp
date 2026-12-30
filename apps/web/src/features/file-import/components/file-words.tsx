import type {ReactNode} from 'react';

import {Fold} from '@/components/core/fold';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';

import {formatFileSize} from '../utils/import-format';
import {FileList, FileName} from './file-choice';

export function FileWords({files, children}: {files: readonly File[]; children?: ReactNode}) {
  const [only, ...rest] = files;
  return (
    <>
      {only && rest.length === 0 ? (
        <span className='flex max-w-full min-w-0'>
          <FileName name={only.name} />
          <span className='shrink-0 whitespace-pre tabular-nums'>
            {` · ${formatFileSize(only.size)}`}
          </span>
        </span>
      ) : (
        <span className='block'>{countLabel(files.length, 'file')}</span>
      )}
      {children && <span className='block tabular-nums'>{children}</span>}
    </>
  );
}

export function ChosenFiles({files, isApart = false}: {files: readonly File[]; isApart?: boolean}) {
  if (files.length === 1) return null;
  return (
    <div className={cn(isApart && 'pt-3.5')}>
      <div className='border-b border-rule'>
        <Fold title='Chosen files' value={formatCount(files.length)}>
          <FileList files={files} />
        </Fold>
      </div>
    </div>
  );
}
