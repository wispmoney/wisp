import {Choice} from './choice';
import {DateField} from './field';
import {FieldPair} from './field-pair';
import type {FailureInPlace} from './gives-way';

export type DatePreset = {value: string; label: string; note?: string; from: string; to: string};
export type DateRangeValue = {preset: string | null; from: string; to: string};

type DateRangeProps = {
  presets: DatePreset[];
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  failure?: FailureInPlace;
  wrong?: 'from' | 'to';
};

export function DateRange({presets, value, onChange, failure, wrong = 'to'}: DateRangeProps) {
  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-col'>
        {presets.map((preset) => (
          <Choice
            key={preset.value}
            checked={value.preset === preset.value}
            note={preset.note}
            onClick={() => onChange({preset: preset.value, from: preset.from, to: preset.to})}
          >
            {preset.label}
          </Choice>
        ))}
      </div>
      <FieldPair holds='dates' failure={failure}>
        {(wrongField) => (
          <>
            <DateField
              label='From'
              value={value.from}
              {...(wrong === 'from' && wrongField)}
              onChange={(event) => onChange({...value, preset: null, from: event.target.value})}
            />
            <DateField
              label='To'
              value={value.to}
              {...(wrong === 'to' && wrongField)}
              onChange={(event) => onChange({...value, preset: null, to: event.target.value})}
            />
          </>
        )}
      </FieldPair>
    </div>
  );
}
