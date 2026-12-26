import {Menu as BaseMenu} from '@base-ui/react/menu';
import {Check, ChevronRight} from 'lucide-react';
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  cloneElement,
  createContext,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import {cn} from '@/utils/cn';

import {Layer, LayerHeader} from './layer';
import {ignoresNotices} from './notice';
import {marksLayerOpen} from './page-marks';
import {POPOVER_FRAME, SCREEN_EDGE_GAP} from './popup';
import {PopupContent} from './popup-content';
import {StepMovement} from './step-movement';
import {KEEPS_SIDE, usePopupPlace} from './use-popup-place';
import {useStepFocus} from './use-step-focus';
import {useWide} from './use-wide';

type InSheet = {close: () => void};
const SheetMenu = createContext<InSheet | null>(null);
type Radio = {value: string; onValueChange: (value: string) => void};
const RadioContext = createContext<Radio | null>(null);

const OPTION = cn(
  'row-surface flex min-h-option w-full items-center gap-4 text-left font-text text-option text-ink outline-none',
  '[--fill-inset:var(--inset-option)] [--fill-radius:var(--radius-option)]',
  'disabled:opacity-50 data-disabled:opacity-50 [&_svg]:shrink-0 [&_svg]:icon-stroke',
  '[&>svg:first-child]:size-option-glyph',
);
const CHECKED = 'text-action';
const EXPLAINED = 'py-1.5 text-ink-quiet disabled:opacity-100 data-disabled:opacity-100';
const CHECK = <Check aria-hidden className='ml-auto size-check' />;

const STEPS_BACK = ['escape-key', 'outside-press'];

type MenuProps = {
  title: string;
  trigger: ReactElement<{onClick?: (event: MouseEvent<HTMLElement>) => void}>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  step?: {title: string; content: (close: () => void) => ReactNode; onBack: () => void} | null;
  children: ReactNode;
};

export function Menu({title, trigger, open: shown, onOpenChange, step, children}: MenuProps) {
  const wide = useWide();
  const [ownOpen, setOwnOpen] = useState(false);
  const open = shown ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const titleId = useId();
  const [triggerNode, setTriggerNode] = useState<HTMLElement | null>(null);
  const {side, whole, gap, onParts} = usePopupPlace(open && wide, triggerNode, 'bottom');
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const shownTitle = step?.title ?? title;
  useStepFocus(open && wide, shownTitle, titleRef, body);

  const steppedBackOnPress = useRef(false);
  const change = (next: boolean, details: BaseMenu.Root.ChangeEventDetails) => {
    const {reason, event} = details;
    // Base UI: one mouse press outside a menu asks to close it at pointerdown and again at mousedown.
    const isSamePress = event.type === 'mousedown' && steppedBackOnPress.current;
    steppedBackOnPress.current = false;
    if (isSamePress) {
      details.cancel();
      event.preventDefault();
    } else if (step && STEPS_BACK.includes(reason)) {
      details.cancel();
      steppedBackOnPress.current = event.type === 'pointerdown';
      step.onBack();
    } else setOpen(next);
  };

  if (!wide)
    return (
      <>
        {cloneElement(trigger, {
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          onClick: (event: MouseEvent<HTMLElement>) => {
            trigger.props.onClick?.(event);
            setOpener(event.currentTarget);
            setOpen(true);
          },
        } as object)}
        <Layer
          open={open}
          title={shownTitle}
          opener={opener}
          onClose={() => setOpen(false)}
          onBack={step?.onBack}
        >
          <StepMovement step={shownTitle} place={step ? 1 : 0}>
            {step ? (
              step.content(() => setOpen(false))
            ) : (
              <SheetMenu value={{close: () => setOpen(false)}}>{children}</SheetMenu>
            )}
          </StepMovement>
        </Layer>
      </>
    );

  return (
    <BaseMenu.Root open={open} onOpenChange={(...asked) => ignoresNotices(change)(...asked)}>
      <BaseMenu.Trigger ref={setTriggerNode} render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side={side}
          collisionAvoidance={KEEPS_SIDE}
          align='end'
          sideOffset={gap}
          collisionPadding={SCREEN_EDGE_GAP}
          className='z-40'
        >
          <BaseMenu.Popup
            ref={marksLayerOpen}
            {...(step && {role: 'dialog'})}
            aria-labelledby={titleId}
            data-layer='menu'
            className={POPOVER_FRAME}
          >
            <PopupContent whole={whole} onParts={onParts} className='whole:-mx-4.5 whole:px-4.5'>
              <LayerHeader
                presentation='popover'
                title={shownTitle}
                titleRef={titleRef}
                titleId={titleId}
                inMenu
                onBack={step?.onBack}
                onClose={() => setOpen(false)}
              />
              <div
                ref={setBody}
                data-popup-body
                className='-mx-bleed under-lid min-h-0 flex-1 scroll-pt-(--under-lid) overflow-auto overscroll-contain rounded-focus px-bleed lid-room pb-2 focus-ring focus-inside focus-visible:z-31 whole:flex-none whole:overscroll-auto'
              >
                <StepMovement step={shownTitle} place={step ? 1 : 0}>
                  {step ? step.content(() => setOpen(false)) : children}
                </StepMovement>
              </div>
            </PopupContent>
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
  reason?: string;
  value?: string;
  opensStep?: boolean;
  children: ReactNode;
};

export function MenuItem({
  icon,
  onSelect,
  disabled = false,
  reason,
  value,
  opensStep = false,
  children,
}: MenuItemProps) {
  const sheet = use(SheetMenu);
  const content = (
    <>
      {icon}
      {reason ? (
        <span className='min-w-0'>
          <span className='block'>{children}</span>
          <span className='block text-detail'>{reason}</span>
        </span>
      ) : (
        children
      )}
      {value && <span className='ml-auto text-right text-detail text-ink-quiet'>{value}</span>}
      {opensStep && (
        <ChevronRight
          aria-hidden
          className={cn('-ml-1 size-4 text-ink-quiet', !value && 'ml-auto')}
        />
      )}
    </>
  );
  if (sheet)
    return (
      <button
        type='button'
        disabled={disabled || reason !== undefined}
        data-option
        className={cn(OPTION, reason && EXPLAINED)}
        onClick={() => {
          if (!opensStep) sheet.close();
          onSelect();
        }}
      >
        {content}
      </button>
    );
  return (
    <BaseMenu.Item
      render={<button type='button' />}
      nativeButton
      disabled={disabled || reason !== undefined}
      data-option
      closeOnClick={!opensStep}
      className={cn(OPTION, reason && EXPLAINED)}
      onClick={onSelect}
    >
      {content}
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

export const MenuDivider = () => <div role='separator' className='my-1.5 border-t border-rule' />;

const CHOSEN = '[aria-checked="true"], [aria-pressed="true"]';
const KEY_STEPS: Partial<Record<string, (at: number, count: number) => number>> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

export function MenuStartsAtChosen({children}: {children: ReactNode}) {
  const inSheet = use(SheetMenu) !== null;
  const options = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = options.current!.closest('[data-layer]')!;
    const toChosen = () => options.current?.querySelector<HTMLElement>(CHOSEN)?.focus();
    if (layer.matches(':focus-within')) return toChosen();
    const afterFirstFocus = () => queueMicrotask(toChosen);
    layer.addEventListener('focusin', afterFirstFocus, {once: true});
    return () => layer.removeEventListener('focusin', afterFirstFocus);
  }, []);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-option]')];
    all[step(all.indexOf(event.target as HTMLElement), all.length)].focus();
  };
  return (
    <div ref={options} onKeyDown={inSheet ? move : undefined}>
      {children}
    </div>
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
