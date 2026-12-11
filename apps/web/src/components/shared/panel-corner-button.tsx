import {ArrowLeft, X} from 'lucide-react';

import {Button} from '@/components/ui/button';
import {cn} from '@/utils/cn';

// On a phone or touch screen a corner button grows from 36px to 44px; it moves out by half that, so its icon stays
// level with the panel's kind line, and in the same place in every panel.
const PLACE = {
  /** Over a panel's scrolling content, on the panel's own fill so it reads as on top of it. */
  pinned: {
    size: 'corner',
    box: 'top-3 bg-card max-sm:top-2 pointer-coarse:top-2',
    back: 'left-3 max-sm:left-2 pointer-coarse:left-2',
    close: 'right-3 max-sm:right-2 pointer-coarse:right-2',
  },
  /** In a bottom sheet, at a finger's size on any screen. */
  sheet: {size: 'cornerSheet', box: 'top-2', back: 'left-2', close: 'right-2'},
  /** Inside a panel's padded content, which it overhangs to stand where `pinned` does. */
  inset: {
    size: 'corner',
    box: '-top-3 max-sm:-top-4 pointer-coarse:-top-4',
    back: '-left-1 max-sm:-left-2 pointer-coarse:-left-2',
    close: '-right-1 max-sm:-right-2 pointer-coarse:-right-2',
  },
} as const;

/** A panel's Close, in its top-right corner, or its Back, in the top-left. */
export function PanelCornerButton({
  action,
  place,
  label,
  onClick,
}: {
  action: 'back' | 'close';
  place: keyof typeof PLACE;
  /** The accessible name: "Close merchant". */
  label: string;
  onClick: () => void;
}) {
  const Icon = action === 'back' ? ArrowLeft : X;
  return (
    <Button
      variant='quiet'
      size={PLACE[place].size}
      className={cn('absolute z-10', PLACE[place].box, PLACE[place][action])}
      aria-label={label}
      onClick={onClick}
    >
      <Icon aria-hidden='true' />
    </Button>
  );
}
