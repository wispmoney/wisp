import type {BankImportDateFormat} from '@wisp/contracts';
import {useState} from 'react';

import {ChoiceRows} from '@/components/core/choice-rows';
import type {FailureInPlace} from '@/components/core/gives-way';

import type {ShownProposal} from '../utils/layout-mapping';
import {bothReadings} from '../utils/written-dates';

export function DateQuestion({
  proposal: {dateExample, mapping},
  busy,
  isReading,
  failure,
  onAnswer,
}: {
  proposal: ShownProposal;
  busy: boolean;
  isReading: boolean;
  failure: FailureInPlace;
  onAnswer: (dateFormat: BankImportDateFormat) => void;
}) {
  const [asked, setAsked] = useState(mapping.dateFormat);
  const readings = bothReadings(dateExample, mapping.dateFormat);
  return (
    <ChoiceRows
      label={`Is ${dateExample.written.replace(/ /g, '\u00a0')} ${readings.map(({day}) => day).join(' or ')}?`}
      hint={
        <span role='status'>
          {isReading
            ? 'Reading your file again…'
            : "If you're not sure, check your bank's statement."}
        </span>
      }
      value={isReading ? asked : mapping.dateFormat}
      onValueChange={(dateFormat) => {
        setAsked(dateFormat);
        onAnswer(dateFormat);
      }}
      busy={busy}
      failure={failure}
      rows={readings.map(({dateFormat, read}) => ({value: dateFormat, title: read}))}
    />
  );
}
