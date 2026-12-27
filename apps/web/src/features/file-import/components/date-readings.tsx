import {DataTable} from '@/components/core/data-table';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';

import type {DateReading} from '../utils/written-dates';

export function DateReadings({reading, counts}: {reading: DateReading | null; counts: boolean}) {
  const problem = (words: string) => <span className='text-negative'>{words}</span>;
  const missing = problem('No date column');
  const read = reading?.read ?? problem('Not a date');
  if (counts)
    return (
      <PropertyGroup>
        <PropertyRow label='First date' value={reading ? read : missing} />
      </PropertyGroup>
    );
  return (
    <DataTable
      label='Dates'
      names='short'
      head={['Date in the file', 'Read as']}
      rows={[{key: 'first', cells: reading ? [reading.written, read] : [missing, '–']}]}
    />
  );
}
