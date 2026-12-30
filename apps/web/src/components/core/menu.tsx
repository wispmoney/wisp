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

import {afterFirstFocus} from './after-first-focus';
import {EdgeFades} from './edge-fades';
import {Layer, LayerHeader} from './layer';
import {ignoresNotices} from './notice';
import {marksLayerOpen} from './page-marks';
import {FOOT_AS_SIDES, SCREEN_EDGE_GAP, popoverFrame} from './popup';
import {PopupContent} from './popup-content';
import {StepMovement} from './step-movement';
import {KEEPS_SIDE, usePopupPlace} from './use-popup-place';
import {useWide} from './use-wide';

type InLayer = {close: () => void};
const LayerMenu = createContext<InLayer | null>(null);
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

type MenuProps = {
  title: string;
  trigger: ReactElement<{onClick?: (event: MouseEvent<HTMLElement>) => void}>;
  field?: HTMLElement | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

type StepMenuProps = Omit<MenuProps, 'field'> & {
  step: {title: string; content: (close: () => void) => ReactNode; onBack: () => void} | null;
};

function useOpen({open, onOpenChange}: Pick<MenuProps, 'open' | 'onOpenChange'>) {
  const [ownOpen, setOwnOpen] = useState(false);
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  return [open ?? ownOpen, setOpen] as const;
}

function MenuInLayer({title, trigger, step, children, ...props}: StepMenuProps) {
  const [open, setOpen] = useOpen(props);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const options = useRef<HTMLDivElement>(null);
  const moveAmongOptions = (event: KeyboardEvent<HTMLElement>) => {
    const move = KEY_STEPS[event.key];
    const all = [
      ...(options.current?.querySelectorAll<HTMLElement>('[data-option]:enabled') ?? []),
    ];
    const next = move && all[move(all.indexOf(event.target as HTMLElement), all.length)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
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
      <div role='presentation' className='contents' onKeyDown={moveAmongOptions}>
        <Layer
          open={open}
          title={step?.title ?? title}
          opener={opener}
          onClose={() => setOpen(false)}
          onBack={step?.onBack}
        >
          <StepMovement step={step?.title ?? title} place={step ? 1 : 0}>
            {step ? (
              step.content(() => setOpen(false))
            ) : (
              <LayerMenu value={{close: () => setOpen(false)}}>
                <div ref={options} data-ends-in-rows>
                  {children}
                </div>
              </LayerMenu>
            )}
          </StepMovement>
        </Layer>
      </div>
    </>
  );
}

export const StepMenu = (props: StepMenuProps) => <MenuInLayer {...props} />;

export function Menu({title, trigger, field, children, ...props}: MenuProps) {
  const wide = useWide();
  const [open, setOpen] = useOpen(props);
  const titleId = useId();
  const [triggerNode, setTriggerNode] = useState<HTMLElement | null>(null);
  const {side, whole, gap, onParts} = usePopupPlace(open && wide, field ?? triggerNode, 'bottom');

  if (!wide)
    return (
      <MenuInLayer title={title} trigger={trigger} open={open} onOpenChange={setOpen} step={null}>
        {children}
      </MenuInLayer>
    );

  return (
    <BaseMenu.Root open={open} onOpenChange={ignoresNotices((next) => setOpen(next))}>
      <BaseMenu.Trigger ref={setTriggerNode} render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          anchor={field ?? undefined}
          side={side}
          collisionAvoidance={KEEPS_SIDE}
          align='end'
          sideOffset={gap}
          collisionPadding={SCREEN_EDGE_GAP}
          className='z-40'
        >
          <BaseMenu.Popup
            ref={marksLayerOpen}
            aria-labelledby={titleId}
            data-layer='menu'
            className={popoverFrame({asWideAsAnchor: Boolean(field)})}
          >
            <PopupContent
              whole={whole}
              onParts={onParts}
              className='[--popup-bleed:--spacing(4.5)]'
            >
              <LayerHeader
                presentation='popover'
                title={title}
                titleId={titleId}
                decorative
                onClose={() => setOpen(false)}
              />
              <MenuBody>{children}</MenuBody>
            </PopupContent>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

function MenuBody({children}: {children: ReactNode}) {
  const body = useRef<HTMLDivElement>(null);
  return (
    <div
      className={cn(
        'relative isolate -mx-bleed under-lid foot-as-sides flex min-h-0 flex-1 flex-col whole:flex-none',
        FOOT_AS_SIDES.popover,
      )}
    >
      <div
        ref={body}
        data-popup-body
        data-ends-in-rows
        className='min-h-0 flex-1 fade-room lid-room overflow-auto overscroll-contain rounded-focus px-bleed pb-2 focus-ring focus-inside focus-visible:z-31 whole:flex-none whole:overscroll-auto'
      >
        {children}
      </div>
      <EdgeFades scroller={body} />
    </div>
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
  const layerMenu = use(LayerMenu);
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
    </>
  );
  if (layerMenu)
    return (
      <button
        type='button'
        disabled={disabled || reason !== undefined}
        data-option
        className={cn(OPTION, reason && EXPLAINED)}
        onClick={() => {
          if (!opensStep) layerMenu.close();
          onSelect();
        }}
      >
        {content}
        {opensStep && (
          <ChevronRight
            aria-hidden
            className={cn('-ml-1 size-4 text-ink-quiet', !value && 'ml-auto')}
          />
        )}
      </button>
    );
  return (
    <BaseMenu.Item
      render={<button type='button' />}
      nativeButton
      disabled={disabled || reason !== undefined}
      data-option
      className={cn(OPTION, reason && EXPLAINED)}
      onClick={onSelect}
    >
      {content}
    </BaseMenu.Item>
  );
}

export function MenuGroup({label, children}: {label: string; children: ReactNode}) {
  const layerMenu = use(LayerMenu);
  const labelId = useId();
  const heading = (
    <span id={labelId} className='mt-4.5 mb-2.25 block font-text text-group text-ink-quiet'>
      {label}
    </span>
  );
  if (layerMenu)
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
  ArrowUp: (at, count) => (Math.max(at, 0) - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

export function MenuStartsAtChosen({children}: {children: ReactNode}) {
  const options = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      afterFirstFocus(options.current!, () =>
        options.current?.querySelector<HTMLElement>(CHOSEN)?.focus(),
      ),
    [],
  );
  return <div ref={options}>{children}</div>;
}

export function MenuRadioGroup({value, onValueChange, children}: Radio & {children: ReactNode}) {
  const layerMenu = use(LayerMenu);
  return (
    <RadioContext value={{value, onValueChange}}>
      {layerMenu ? (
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
  const layerMenu = use(LayerMenu);
  const radio = use(RadioContext)!;
  const checked = radio.value === value;
  if (layerMenu)
    return (
      <button
        type='button'
        aria-pressed={checked}
        data-option
        className={cn(OPTION, checked && CHECKED)}
        onClick={() => {
          layerMenu.close();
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
