import {Button} from '@/components/core/button';
import type {UndoState} from '@/features/banking/api/use-category-correction';

import {canUndo} from '../../utils/details';

export function UndoButton({undo, onUndo}: {undo: UndoState; onUndo: () => void}) {
  if (!canUndo(undo)) return null;
  return (
    <Button variant='header' busy={undo.kind === 'undoing'} onClick={onUndo}>
      Undo
    </Button>
  );
}
