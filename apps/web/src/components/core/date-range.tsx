import {useId} from 'react';

import {Choice} from './choice';
import {DateField} from './field';
import {type FailureInPlace, GivesWay} from './gives-way';

export type DatePreset = {value: string; label: string; from: string; to: string};
export type DateRangeValue = {preset: string | null; from: string; to: string};

type DateRangeProps = {
  presets: DatePreset[];
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  failure?: FailureInPlace;
};

export function DateRange({presets, value, onChange, failure}: DateRangeProps) {
  const lineId = useId();
  const failed = failure?.text !== undefined;
  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-col'>
        {presets.map((preset) => (
          <Choice
            key={preset.value}
            checked={value.preset === preset.value}
            onClick={() => onChange({preset: preset.value, from: preset.from, to: preset.to})}
          >
            {preset.label}
          </Choice>
        ))}
      </div>
      <div className='grid grid-cols-2 gap-2.25'>
        <DateField
          label='From'
          value={value.from}
          onChange={(event) => onChange({...value, preset: null, from: event.target.value})}
        />
        <DateField
          label='To'
          value={value.to}
          aria-invalid={failed || undefined}
          aria-describedby={failed ? lineId : undefined}
          onChange={(event) => onChange({...value, preset: null, to: event.target.value})}
        />
        {failure && (
          <span className='col-span-2 font-text text-detail'>
            <GivesWay failure={failure} id={lineId}>
              {null}
            </GivesWay>
          </span>
        )}
      </div>
    </div>
  );
}
