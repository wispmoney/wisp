import {type ReactNode, useId} from 'react';

export function ResultGroup({name, children}: {name: string; children: ReactNode}) {
  const id = useId();
  return (
    <section role='group' aria-labelledby={id}>
      <h3 id={id} className='pt-3 pb-1 font-text text-group text-ink-quiet'>
        {name}
      </h3>
      {children}
    </section>
  );
}
