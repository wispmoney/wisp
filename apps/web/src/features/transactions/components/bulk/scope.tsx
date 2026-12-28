import {countText} from '@/utils/counts';

import type {BulkPicks} from './bulk-draft';

export function Scope({
  draft: {selection, selected: picked},
  selected = picked,
}: {
  draft: BulkPicks;
  selected?: number;
}) {
  return (
    <>
      {countText(selected)} {selection.filter ? 'matching' : 'selected'}{' '}
      {selected === 1 ? 'transaction' : 'transactions'}
    </>
  );
}
