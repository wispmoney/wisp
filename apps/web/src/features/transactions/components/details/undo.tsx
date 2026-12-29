import {Undo2} from 'lucide-react';

import {Button} from '@/components/core/button';
import type {UndoState} from '@/features/banking/api/use-category-correction';
import {useIsOnline} from '@/hooks/use-connection';

import {canUndo} from '../../utils/details';

export function UndoButton({undo, onUndo}: {undo: UndoState; onUndo: () => void}) {
  const online = useIsOnline();
  if (!canUndo(undo)) return null;
  return (
    <Button
      variant='header'
      busy={undo.kind === 'undoing'}
      disabled={!online}
      onClick={onUndo}
      icon={<Undo2 aria-hidden />}
      className='not-tight-header:[&>.icon-line]:hidden'
    >
      <span className='tight-header:sr-only'>Undo</span>
    </Button>
  );
}
