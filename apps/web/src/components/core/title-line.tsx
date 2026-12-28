import type {ReactNode} from 'react';

export function TitleLine({
  lead,
  tools,
  children,
}: {
  lead?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-title-line
      className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 max-sm:gap-x-0.5'
    >
      <div className='flex min-w-0 grow-9999 basis-[min-content] items-center gap-x-2 max-sm:gap-x-1'>
        {lead}
        {children}
      </div>
      {tools && <div className='flex grow items-center [&>*]:ml-auto'>{tools}</div>}
    </div>
  );
}
