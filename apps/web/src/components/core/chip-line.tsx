import {ScrollArea} from '@base-ui/react/scroll-area';
import {type ReactNode, type RefObject, useLayoutEffect, useRef} from 'react';

import {EdgeFades} from './edge-fades';

const CHIP = '[data-filter-chip]';

type ChipLineProps = {
  settings: Record<string, string>;
  chipsRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
};

export function ChipLine({settings, chipsRef, children}: ChipLineProps) {
  const view = useRef<HTMLDivElement>(null);
  const shown = useRef(settings);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = settings;
    const changed = Object.keys(settings).findIndex((key) => settings[key] !== before[key]);
    const chip = chipsRef.current!.querySelectorAll(CHIP)[changed];
    if (chip) bringIntoLine(view.current!, chip);
  }, [settings, chipsRef]);
  return (
    <ScrollArea.Root className='relative isolate -my-1 min-w-0 flex-1'>
      <ScrollArea.Viewport
        ref={view}
        tabIndex={-1}
        className='chip-line overscroll-x-contain py-1 outline-none'
        onFocus={({target}) => {
          const chip = target.closest(CHIP);
          if (!chip || !target.matches(':focus-visible')) return;
          const fits =
            chip.clientWidth + 2 * roomBeside(view.current!) <= view.current!.clientWidth;
          bringIntoLine(view.current!, fits ? chip : target);
        }}
      >
        <div
          ref={chipsRef}
          className='flex w-max gap-x-1.5 gap-y-1 pr-px wide:w-auto wide:flex-wrap wide:pr-0'
        >
          {children}
        </div>
      </ScrollArea.Viewport>
      <EdgeFades scroller={view} />
    </ScrollArea.Root>
  );
}

const roomBeside = (view: HTMLElement) => parseFloat(getComputedStyle(view).scrollPaddingLeft);

function bringIntoLine(view: HTMLElement, chip: Element) {
  const room = roomBeside(view);
  const line = view.getBoundingClientRect();
  const box = chip.getBoundingClientRect();
  const before = box.left - line.left - room;
  const after = box.right - line.right + room;
  const left = before < 0 ? before : Math.min(before, Math.max(after, 0));
  const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (left !== 0) view.scrollBy({left, behavior: isStill ? 'auto' : 'smooth'});
}
