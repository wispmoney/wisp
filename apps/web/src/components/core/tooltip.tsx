import {Tooltip as BaseTooltip} from '@base-ui/react/tooltip';
import type {ReactElement} from 'react';

import {SCREEN_EDGE_GAP, TOOLTIP_GAP} from './popup';

/** Phones can't hover, so it never holds anything else. */
export function Tooltip({label, children}: {label: string; children: ReactElement}) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          sideOffset={TOOLTIP_GAP}
          collisionPadding={SCREEN_EDGE_GAP}
          className='z-50'
        >
          <BaseTooltip.Popup
            data-layer='tooltip'
            className='max-w-xs rounded-focus bg-ink px-2.5 py-1.5 font-text text-detail text-paper shadow-notice transition-opacity duration-press data-ending-style:opacity-0 data-starting-style:opacity-0'
          >
            {label}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
