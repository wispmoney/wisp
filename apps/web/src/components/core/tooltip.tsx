import {Tooltip as BaseTooltip} from '@base-ui/react/tooltip';
import {type ReactElement, type ReactNode, useEffect, useRef, useState} from 'react';

import {isHeldKey} from '@/utils/is-held-key';

import {SCREEN_EDGE_GAP, TOOLTIP_GAP} from './popup';

type Placement = Pick<BaseTooltip.Positioner.Props, 'anchor' | 'align' | 'alignOffset' | 'side'>;

function Bubble({children, ...placement}: Placement & {children: ReactNode}) {
  return (
    <BaseTooltip.Portal>
      <BaseTooltip.Positioner
        sideOffset={TOOLTIP_GAP}
        collisionAvoidance={{fallbackAxisSide: 'none'}}
        collisionPadding={SCREEN_EDGE_GAP}
        className='z-50'
        {...placement}
      >
        <BaseTooltip.Popup
          aria-hidden
          data-layer='tooltip'
          className='max-w-xs rounded-focus bg-ink px-2.5 py-1.5 font-text text-detail text-paper shadow-notice transition-opacity duration-press data-ending-style:opacity-0 data-starting-style:opacity-0'
        >
          {children}
        </BaseTooltip.Popup>
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  );
}

export function Tooltip({
  label,
  side,
  children,
}: {
  label: ReactNode;
  side?: 'top' | 'bottom';
  children: ReactElement;
}) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <Bubble side={side}>{label}</Bubble>
    </BaseTooltip.Root>
  );
}

const FOCUS_WAIT_MS = 600;

export function RowTooltip({label}: {label: ReactNode}) {
  const place = useRef<HTMLSpanElement>(null);
  const [row, setRow] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const own = place.current!.closest<HTMLElement>('button, a')!;
    let timer = 0;
    const focused = () => {
      if (own.matches(':focus-visible'))
        timer = window.setTimeout(() => setRow(own), FOCUS_WAIT_MS);
    };
    const left = () => {
      window.clearTimeout(timer);
      setRow(null);
    };
    own.addEventListener('focus', focused);
    own.addEventListener('blur', left);
    own.addEventListener('click', left);
    return () => {
      window.clearTimeout(timer);
      own.removeEventListener('focus', focused);
      own.removeEventListener('blur', left);
      own.removeEventListener('click', left);
    };
  }, []);
  useEffect(() => {
    if (!row) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isHeldKey(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setRow(null);
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [row]);
  return (
    <>
      <span ref={place} hidden />
      <BaseTooltip.Root open={row !== null}>
        <Bubble
          side='bottom'
          align='start'
          anchor={row}
          alignOffset={() =>
            place.current!.parentElement!.getBoundingClientRect().left -
            row!.getBoundingClientRect().left
          }
        >
          {label}
        </Bubble>
      </BaseTooltip.Root>
    </>
  );
}
