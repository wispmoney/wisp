import {type ReactNode, useId} from 'react';

export function ResultGroup({
  name,
  note,
  children,
}: {
  name: string;
  note?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section role='group' aria-labelledby={id}>
      <h3
        id={id}
        className='flex justify-between gap-x-3 pt-3 pb-1 font-text text-group text-ink-quiet'
      >
        {name}
        {note && <span className='tabular-nums'>{note}</span>}
      </h3>
      {children}
    </section>
  );
}
