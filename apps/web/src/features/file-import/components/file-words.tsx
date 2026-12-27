import {type ReactNode, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';

import {formatFileSize, plural} from '../utils/import-format';
import {FileList, FileName} from './file-choice';

const TITLE = 'Chosen files';

export function ChosenFiles({files}: {files: readonly File[]}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (files.length === 1)
    return (
      <span className='flex max-w-full min-w-0'>
        <FileName name={files[0].name} />
        <span className='shrink-0 whitespace-pre tabular-nums'>
          {` · ${formatFileSize(files[0].size)}`}
        </span>
      </span>
    );
  return (
    <>
      <Button ref={opener} variant='text' height='line' onClick={() => setOpen(true)}>
        {plural(files.length, 'file')}
      </Button>
      <Layer open={open} title={TITLE} opener={() => opener.current} onClose={() => setOpen(false)}>
        <FileList files={files} />
      </Layer>
    </>
  );
}

export function FileWords({files, children}: {files: readonly File[]; children?: ReactNode}) {
  return (
    <>
      <ChosenFiles files={files} />
      {children && <span className='block tabular-nums'>{children}</span>}
    </>
  );
}
