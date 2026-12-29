import type {ReactNode} from 'react';

export function BankLabel({
  name,
  nameId,
  total,
}: {
  name: ReactNode;
  nameId?: string;
  total?: ReactNode;
}) {
  return (
    <header data-bank-label className='flex flex-wrap items-baseline gap-x-3 pb-1 font-text'>
      <h2 id={nameId} className='min-w-0 flex-[1_1_60%] text-group wrap-anywhere text-ink-quiet'>
        {name}
      </h2>
      {total && (
        <span className='ml-auto text-group-value whitespace-nowrap text-ink-quiet tabular-nums'>
          {total}
        </span>
      )}
    </header>
  );
}
