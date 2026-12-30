import type {ReactNode} from 'react';

type FactsListProps = {
  facts: readonly (readonly [label: string, value: ReactNode])[];
  'data-testid'?: string;
};

export function FactsList({facts, ...props}: FactsListProps) {
  return (
    <dl className='grid grid-cols-1 gap-y-3 pb-3 font-text' {...props}>
      {facts.map(([label, value]) => (
        <div key={label} className='min-w-0'>
          <dt className='text-detail wrap-anywhere text-ink-quiet'>{label}</dt>
          <dd className='mt-0.5 text-property-value font-normal wrap-anywhere text-ink'>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
