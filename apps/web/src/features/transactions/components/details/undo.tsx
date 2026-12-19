import {Button} from '@/components/core/button';
import type {UndoState} from '@/features/banking/api/use-category-correction';

import {canUndo} from '../../utils/details';

export function UndoButton({undo, onUndo}: {undo: UndoState; onUndo: () => void}) {
  if (!canUndo(undo)) return null;
  return (
    <Button
      variant='text'
      className='mx-0 min-h-control px-2 wide:min-h-layer-button wide:text-control'
      busy={undo.kind === 'undoing'}
      busyLabel='Undoing…'
      onClick={onUndo}
    >
      Undo
    </Button>
  );
}
