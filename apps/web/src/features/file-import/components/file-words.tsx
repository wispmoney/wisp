import type {ReactNode} from 'react';

export function FileWords({files, children}: {files: readonly File[]; children?: ReactNode}) {
  return (
    <>
      <span className='block wrap-anywhere'>
        {files.length === 1 ? files[0].name : `${files.length} files`}
      </span>
      {children && <span className='block tabular-nums'>{children}</span>}
    </>
  );
}
