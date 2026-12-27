import type {ComponentProps} from 'react';

import {PropertyRow} from '@/components/core/property-row';
import {WidestLabel} from '@/components/core/widest-label';

type SavingRowProps = {[data: `data-${string}`]: string | undefined} & {
  label: string;
  value: string;
  saving: boolean;
  oneLine?: boolean;
  onOpen: NonNullable<ComponentProps<typeof PropertyRow>['onClick']>;
};

export function SavingRow({label, value, saving, oneLine, onOpen, ...data}: SavingRowProps) {
  const waiting = <span className='inline-block text-ink-quiet'>Saving…</span>;
  const inItsRoom = oneLine ? (
    waiting
  ) : (
    <WidestLabel holdsHeight labels={[value]}>
      {waiting}
    </WidestLabel>
  );
  return (
    <>
      <PropertyRow
        label={label}
        value={saving ? inItsRoom : value}
        oneLine={oneLine}
        busy={saving}
        onClick={onOpen}
        {...data}
      />
      <span role='status' className='sr-only font-text'>
        {saving && 'Saving…'}
      </span>
    </>
  );
}
