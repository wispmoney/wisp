import {DataTable} from '@/components/core/data-table';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';

import type {DateReading} from '../utils/written-dates';

export function DateReadings({reading: {written, read}}: {reading: DateReading}) {
  if (written === null)
    return (
      read && (
        <PropertyGroup>
          <PropertyRow label='First date' value={read} />
        </PropertyGroup>
      )
    );
  return (
    <DataTable
      label='Dates'
      names='short'
      head={['Date in the file', 'Read as']}
      rows={[
        {
          key: written,
          cells: [written, read ?? <span className='text-negative'>Not a date</span>],
        },
      ]}
    />
  );
}
