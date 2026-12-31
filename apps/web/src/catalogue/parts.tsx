import {
  type ChangeEvent,
  type ComponentProps,
  type ReactNode,
  useLayoutEffect,
  useState,
} from 'react';

export const LONG_NAME =
  'Example Supermarket Amsterdam Centraal Station Kiosk 4471 Northern Entrance';
export const UNBROKEN = 'EXAMPLESHOPPAYMENTREFERENCE20261218000447120091';

const params = new URLSearchParams(location.search);
const askedSections = params.get('section')?.split(',');
const hasOnlyHeadings = params.has('headings');

export function UnknownSections() {
  useLayoutEffect(() => {
    const drawn = [...document.querySelectorAll('section > h2')].map(({id}) => id);
    const unknown = askedSections?.filter((id) => !drawn.includes(id));
    if (unknown?.length) throw new Error(`The catalogue has no section "${unknown.join(', ')}".`);
  }, []);
  return null;
}

export function Chapter({id, title, children}: {id: string; title: string; children: ReactNode}) {
  if (askedSections && !askedSections.includes(id)) return null;
  return (
    <section aria-labelledby={id} className='border-t border-rule py-8'>
      <h2 id={id} className='pb-4 font-display text-heading text-ink'>
        {title}
      </h2>
      {!hasOnlyHeadings && children}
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

export function ForcedWithin({
  parts,
  force,
  children,
  ...props
}: ComponentProps<'div'> & {parts: string; force: string}) {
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

type TypedText = {
  text: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onClear: () => void;
};

export function Typed({
  first = '',
  children,
}: {
  first?: string;
  children: (typed: TypedText) => ReactNode;
}) {
  const [text, setText] = useState(first);
  return children({
    text,
    onChange: ({target}) => setText(target.value),
    onClear: () => setText(''),
  });
}
