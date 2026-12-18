import {Check} from 'lucide-react';

import {CHOICE_LIST, SHEET_CHOICE_ROW} from '@/components/ui/choice-list';
import {cn} from '@/utils/cn';

export type PickOneOption = {
  key: string;
  label: string;
  isChosen: boolean;
  onChoose: () => void;
};

const STEPS: Record<string, number | undefined> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

export function PickOneList({
  label,
  options,
  className,
}: {
  label: string;
  options: PickOneOption[];
  className?: string;
}) {
  return (
    <div
      role='radiogroup'
      aria-label={label}
      className={cn(CHOICE_LIST, className)}
      onKeyDown={(event) => {
        const step = STEPS[event.key];
        if (!step) return;
        event.preventDefault();
        const radios = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ];
        const from = radios.indexOf(event.target as HTMLButtonElement);
        radios[(from + step + radios.length) % radios.length].focus();
      }}
    >
      {options.map(({key, label: name, isChosen, onChoose}) => (
        <button
          key={key}
          type='button'
          role='radio'
          aria-checked={isChosen}
          onClick={onChoose}
          className={cn(SHEET_CHOICE_ROW, 'flex items-center justify-between')}
        >
          {name}
          {isChosen && <Check aria-hidden='true' className='size-4 text-primary' />}
        </button>
      ))}
    </div>
  );
}
