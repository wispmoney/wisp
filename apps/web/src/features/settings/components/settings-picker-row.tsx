import type {ReactNode} from 'react';

import {PickerOverlay} from '@/components/shared/picker-overlay';
import {PickerSaving, PickerTrigger, SavingAnnouncement} from '@/components/shared/picker-trigger';
import {PropertyRow} from '@/components/shared/property-list';

export function SettingsPickerRow({
  id,
  label,
  value,
  saving,
  description,
  'data-testid': testId,
  children,
}: {
  id: string;
  label: string;
  value: ReactNode;
  saving: boolean;
  description: string;
  'data-testid'?: string;
  children: (close: () => void) => ReactNode;
}) {
  const fieldId = `${id}-field`;

  return (
    <PropertyRow id={id} label={label} htmlFor={fieldId}>
      <SavingAnnouncement saving={saving} />
      <PickerOverlay
        title={label}
        description={description}
        trigger={(open) => (
          <PickerTrigger
            id={fieldId}
            aria-expanded={open}
            busy={saving}
            data-testid={testId}
            className='-ml-3.25 w-[calc(100%+--spacing(3.25))] max-sm:h-11 pointer-coarse:h-11'
          >
            {saving ? <PickerSaving /> : <span className='min-w-0 truncate'>{value}</span>}
          </PickerTrigger>
        )}
      >
        {children}
      </PickerOverlay>
    </PropertyRow>
  );
}
