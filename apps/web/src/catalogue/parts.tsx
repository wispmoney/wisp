import type {ComponentProps, ReactNode} from 'react';

export const LONG_NAME =
  'Example Supermarket Amsterdam Centraal Station Kiosk 4471 Northern Entrance';
export const UNBROKEN = 'EXAMPLESHOPPAYMENTREFERENCE20261218000447120091';

export function Chapter({id, title, children}: {id: string; title: string; children: ReactNode}) {
  return (
    <section aria-labelledby={id} className='border-t border-rule py-8'>
      <h2 id={id} className='pb-4 font-display text-heading text-ink'>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Specimen({state, children}: {state: string; children: ReactNode}) {
  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <span className='font-text text-detail text-ink-quiet'>{state}</span>
      <div className='min-w-0'>{children}</div>
    </div>
  );
}

export function Specimens({children}: {children: ReactNode}) {
  return <div className='grid gap-6 wide:grid-cols-2'>{children}</div>;
}

export function FocusedWithin({
  parts,
  force = 'focus',
  children,
  ...props
}: ComponentProps<'div'> & {parts: string; force?: string}) {
  return (
    <div
      ref={(sample) => {
        for (const part of sample?.querySelectorAll<HTMLElement>(parts) ?? [])
          part.dataset.force = force;
      }}
      {...props}
    >
      {children}
    </div>
  );
}
