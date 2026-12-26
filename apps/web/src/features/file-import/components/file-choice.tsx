import {fileNameTail, formatFileSize} from '../utils/import-format';

export function FileList({files}: {files: readonly File[]}) {
  return (
    <ul aria-label='Chosen files' className='divide-y divide-rule font-text text-copy text-ink'>
      {files.map((file, index) => {
        const {head, tail} = fileNameTail(file.name);
        return (
          <li
            key={`${index}:${file.name}`}
            className='flex min-h-11 items-center justify-between gap-3 py-2'
          >
            <span title={file.name} className='flex min-w-0'>
              <span className='truncate'>{head}</span>
              <span className='shrink-0 whitespace-pre'>{tail}</span>
            </span>
            <span className='shrink-0 text-detail text-ink-quiet tabular-nums'>
              {formatFileSize(file.size)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
