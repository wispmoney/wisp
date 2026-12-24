import {Choice} from './choice';
import {DateField} from './field';

export type DatePreset = {value: string; label: string; from: string; to: string};
export type DateRangeValue = {preset: string | null; from: string; to: string};

type DateRangeProps = {
  presets: DatePreset[];
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  error?: {field: 'from' | 'to'; text: string};
};

export function DateRange({presets, value, onChange, error}: DateRangeProps) {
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
          error={error?.field === 'from' && error.text}
          onChange={(event) => onChange({...value, preset: null, from: event.target.value})}
        />
        <DateField
          label='To'
          value={value.to}
          error={error?.field === 'to' && error.text}
          onChange={(event) => onChange({...value, preset: null, to: event.target.value})}
        />
      </div>
    </div>
  );
}
