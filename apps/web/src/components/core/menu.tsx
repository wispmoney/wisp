import {Menu as BaseMenu} from '@base-ui/react/menu';
import {Check, X} from 'lucide-react';
import {
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  cloneElement,
  createContext,
  use,
  useId,
  useState,
} from 'react';

import {cn} from '@/utils/cn';

import {IconButton} from './icon-button';
import {Layer} from './layer';
import {POPOVER_FRAME, POPUP_GAP, SCREEN_EDGE_GAP} from './popup';
import {useWide} from './use-wide';

type InSheet = {close: () => void};
const SheetMenu = createContext<InSheet | null>(null);
type Radio = {value: string; onValueChange: (value: string) => void};
const RadioContext = createContext<Radio | null>(null);

const OPTION = cn(
  'row-surface flex min-h-option w-full cursor-pointer items-center gap-4 text-left font-text text-option text-ink outline-none',
  '[--fill-inset:var(--inset-option)] [--fill-radius:var(--radius-option)]',
  'disabled:cursor-default disabled:opacity-50 data-disabled:cursor-default data-disabled:opacity-50 [&_svg]:shrink-0 [&_svg]:icon-stroke',
  '[&>svg:first-child]:size-option-glyph',
);
const CHECKED = 'text-action';
const CHECK = <Check aria-hidden className='ml-auto size-check' />;

type MenuProps = {
  title: string;
  trigger: ReactElement<{onClick?: (event: MouseEvent<HTMLElement>) => void}>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

export function Menu({title, trigger, open: shown, onOpenChange, children}: MenuProps) {
  const wide = useWide();
  const [ownOpen, setOwnOpen] = useState(false);
  const open = shown ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const titleId = useId();

  if (!wide)
    return (
      <>
        {cloneElement(trigger, {
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          onClick: (event: MouseEvent<HTMLElement>) => {
            setOpener(event.currentTarget);
            setOpen(true);
          },
        } as object)}
        <Layer open={open} title={title} opener={opener} onClose={() => setOpen(false)}>
          <SheetMenu value={{close: () => setOpen(false)}}>{children}</SheetMenu>
        </Layer>
      </>
    );

  return (
    <BaseMenu.Root open={open} onOpenChange={setOpen}>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side='bottom'
          align='end'
          sideOffset={POPUP_GAP}
          collisionPadding={SCREEN_EDGE_GAP}
          className='z-40'
        >
          <BaseMenu.Popup aria-labelledby={titleId} data-layer='menu' className={POPOVER_FRAME}>
            <header
              aria-hidden
              className='relative mb-1.5 flex min-h-popover-header shrink-0 items-center justify-center'
            >
              <h2 id={titleId} className='truncate px-12 text-sheet-title'>
                {title}
              </h2>
              <IconButton
                variant='soft'
                label='Close'
                icon={<X />}
                onClick={() => setOpen(false)}
                tabIndex={-1}
                className='absolute right-0'
              />
            </header>
            <div className='-mx-3 min-h-0 flex-1 overflow-auto overscroll-contain px-3 pb-2'>
              {children}
            </div>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

type MenuItemProps = {
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  children: ReactNode;
};

export function MenuItem({icon, onSelect, disabled, children}: MenuItemProps) {
  const sheet = use(SheetMenu);
  if (sheet)
    return (
      <button
        type='button'
        disabled={disabled}
        data-option
        className={OPTION}
        onClick={() => {
          sheet.close();
          onSelect();
        }}
      >
        {icon}
        {children}
      </button>
    );
  return (
    <BaseMenu.Item
      render={<button type='button' />}
      nativeButton
      disabled={disabled}
      data-option
      className={OPTION}
      onClick={onSelect}
    >
      {icon}
      {children}
    </BaseMenu.Item>
  );
}

export function MenuGroup({label, children}: {label: string; children: ReactNode}) {
  const sheet = use(SheetMenu);
  const labelId = useId();
  const heading = (
    <span id={labelId} className='mt-4.5 mb-2.25 block font-text text-group text-ink-quiet'>
      {label}
    </span>
  );
  if (sheet)
    return (
      <div role='group' aria-labelledby={labelId}>
        {heading}
        {children}
      </div>
    );
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel render={heading} />
      {children}
    </BaseMenu.Group>
  );
}

export function MenuRadioGroup({value, onValueChange, children}: Radio & {children: ReactNode}) {
  const sheet = use(SheetMenu);
  return (
    <RadioContext value={{value, onValueChange}}>
      {sheet ? (
        children
      ) : (
        <BaseMenu.RadioGroup value={value} onValueChange={(next: string) => onValueChange(next)}>
          {children}
        </BaseMenu.RadioGroup>
      )}
    </RadioContext>
  );
}

export function MenuRadioItem({value, children}: {value: string; children: ReactNode}) {
  const sheet = use(SheetMenu);
  const radio = use(RadioContext)!;
  const checked = radio.value === value;
  if (sheet)
    return (
      <button
        type='button'
        aria-pressed={checked}
        data-option
        className={cn(OPTION, checked && CHECKED)}
        onClick={() => {
          sheet.close();
          radio.onValueChange(value);
        }}
      >
        {children}
        {checked && CHECK}
      </button>
    );
  return (
    <BaseMenu.RadioItem
      value={value}
      closeOnClick
      render={<button type='button' />}
      nativeButton
      data-option
      className={cn(OPTION, 'data-checked:text-action')}
    >
      {children}
      <BaseMenu.RadioItemIndicator className='ml-auto'>{CHECK}</BaseMenu.RadioItemIndicator>
    </BaseMenu.RadioItem>
  );
}
