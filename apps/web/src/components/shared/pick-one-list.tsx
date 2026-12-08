import {Check} from 'lucide-react';

import {CHOICE_LIST, SHEET_CHOICE_ROW} from '@/components/ui/choice-list';
import {cn} from '@/utils/cn';

export type PickOneOption = {
  key: string;
  label: string;
  isChosen: boolean;
  onChoose: () => void;
};

/** A list where one option can be chosen: the chosen one shows a bare tick, never a box. */
export function PickOneList({
  label,
  options,
  className,
}: {
  /** Names the group: "Sort by". */
  label: string;
  options: PickOneOption[];
  className?: string;
}) {
  return (
    <div role='radiogroup' aria-label={label} className={cn(CHOICE_LIST, className)}>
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
