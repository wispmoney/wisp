import type {BulkPicks} from './bulk-draft';

export function Scope({
  draft: {selection, selected: picked},
  selected = picked,
  note,
}: {
  draft: BulkPicks;
  selected?: number;
  note?: string | null;
}) {
  return (
    <p className='mt-0.75 text-detail text-ink-quiet'>
      {selected.toLocaleString()} {selection.filter ? 'matching' : 'selected'}{' '}
      {selected === 1 ? 'transaction' : 'transactions'}
      {note && ` · ${note}`}
    </p>
  );
}
