import type {ReactNode} from 'react';

export function TitleLine({
  serifTitle,
  lead,
  tools,
  children,
}: {
  serifTitle?: string;
  lead?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 max-sm:gap-x-1'>
      <div className='flex min-w-0 grow-9999 basis-[min-content] items-center gap-x-2 max-sm:gap-x-1'>
        {lead}
        {serifTitle ? (
          <div className='min-w-0'>
            {children}
            <span
              aria-hidden
              data-text={serifTitle}
              className='invisible block h-0 overflow-hidden font-text text-title text-[length:var(--text-title-fit)] after:content-[attr(data-text)]'
            />
          </div>
        ) : (
          children
        )}
      </div>
      {tools && <div className='flex grow items-center [&>*]:ml-auto'>{tools}</div>}
    </div>
  );
}
