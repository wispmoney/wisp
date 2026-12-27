import {ChevronDown} from 'lucide-react';
import {type ComponentProps, Fragment, useRef, useState} from 'react';

import {selectionHaptic} from '@/utils/haptics';

import {Button} from './button';
import {Menu, MenuDivider, MenuRadioGroup, MenuRadioItem, MenuStartsAtChosen} from './menu';

export type ShortOption = {value: string; label: string; detail?: string; startsGroup?: boolean};

type OptionsMenuProps = {
  title: string;
  value: string | null;
  onValueChange: (value: string) => void;
  options: readonly ShortOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ComponentProps<typeof Menu>['trigger'];
};

export function OptionsMenu({
  title,
  value,
  onValueChange,
  options,
  open,
  onOpenChange,
  trigger,
}: OptionsMenuProps) {
  const pointerType = useRef('');
  return (
    <Menu title={title} open={open} onOpenChange={onOpenChange} trigger={trigger}>
      <MenuStartsAtChosen>
        <div
          onPointerDownCapture={(event) => {
            pointerType.current = event.pointerType;
          }}
          onKeyDownCapture={() => {
            pointerType.current = '';
          }}
        >
          <MenuRadioGroup
            value={value ?? ''}
            onValueChange={(next) => {
              if (next !== value) selectionHaptic(pointerType.current);
              onOpenChange(false);
              if (next !== value) onValueChange(next);
            }}
          >
            {options.map((option) => (
              <Fragment key={option.value}>
                {option.startsGroup && <MenuDivider />}
                <MenuRadioItem value={option.value}>
                  {option.detail ? (
                    <span className='flex flex-wrap items-baseline gap-x-2.5'>
                      {option.label}{' '}
                      <span className='text-detail text-ink-quiet'>{option.detail}</span>
                    </span>
                  ) : (
                    option.label
                  )}
                </MenuRadioItem>
              </Fragment>
            ))}
          </MenuRadioGroup>
        </div>
      </MenuStartsAtChosen>
    </Menu>
  );
}

type SelectProps = {
  id?: string;
  label: string;
  value: string | null;
  onValueChange: (value: string) => void;
  options: readonly ShortOption[];
  placeholder?: string;
  locked?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function Select({
  id,
  label,
  value,
  onValueChange,
  options,
  placeholder = 'Choose',
  locked = false,
  open,
  onOpenChange,
}: SelectProps) {
  const [isOpened, setIsOpened] = useState(false);
  const current = options.find((option) => option.value === value)?.label ?? placeholder;
  return (
    <OptionsMenu
      title={label}
      open={open ?? isOpened}
      onOpenChange={(next) => !locked && (onOpenChange ?? setIsOpened)(next)}
      trigger={
        <Button
          id={id}
          variant='soft'
          locked={locked}
          aria-label={`${label}, ${current}`}
          trailingIcon={<ChevronDown />}
        >
          {current}
        </Button>
      }
      {...{value, onValueChange, options}}
    />
  );
}
