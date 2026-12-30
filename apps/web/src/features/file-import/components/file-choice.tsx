import {shownFileName} from '@/utils/account-numbers';

import {fileNameTail, formatFileSize} from '../utils/import-format';

export function FileName({name: real}: {name: string}) {
  const name = shownFileName(real);
  const {head, tail} = fileNameTail(name);
  return (
    <span title={name} className='relative flex min-w-0'>
      <span className='sr-only'>{name}</span>
      <span aria-hidden className='truncate'>
        {head}
      </span>
      <span aria-hidden className='shrink-0 whitespace-pre'>
        {tail}
      </span>
    </span>
  );
}

export function FileList({files}: {files: readonly File[]}) {
  return (
    <ul aria-label='Chosen files' className='divide-y divide-rule font-text text-copy text-ink'>
      {files.map((file, index) => (
        <li
          key={`${index}:${file.name}`}
          className='flex min-h-11 items-center justify-between gap-3 py-2'
        >
          <FileName name={file.name} />
          <span className='shrink-0 text-detail text-ink-quiet tabular-nums'>
            {formatFileSize(file.size)}
          </span>
        </li>
      ))}
    </ul>
  );
}
