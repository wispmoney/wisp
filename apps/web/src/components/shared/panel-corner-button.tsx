import {ArrowLeft, X} from 'lucide-react';

import {Button} from '@/components/ui/button';
import {cn} from '@/utils/cn';

const PLACE = {
  pinned: {
    size: 'corner',
    box: 'top-3 bg-card max-sm:top-2 pointer-coarse:top-2',
    back: 'left-3 max-sm:left-2 pointer-coarse:left-2',
    close: 'right-3 max-sm:right-2 pointer-coarse:right-2',
  },
  beside: {
    size: 'corner',
    box: 'top-3 bg-paper pointer-coarse:top-2',
    back: 'left-3 pointer-coarse:left-2',
    close: 'right-3 pointer-coarse:right-2',
  },
  sheet: {size: 'cornerSheet', box: 'top-2', back: 'left-2', close: 'right-2'},
  inset: {
    size: 'corner',
    box: '-top-3 max-sm:-top-4 pointer-coarse:-top-4',
    back: '-left-1 max-sm:-left-2 pointer-coarse:-left-2',
    close: '-right-1 max-sm:-right-2 pointer-coarse:-right-2',
  },
} as const;

export function PanelCornerButton({
  action,
  place,
  label,
  onClick,
}: {
  action: 'back' | 'close';
  place: keyof typeof PLACE;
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
