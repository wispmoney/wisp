import {useState} from 'react';

type Selection = {
  key: string;
  ids: ReadonlySet<string>;
  anchor: string | null;
  allMatching: boolean;
};

export function useRowSelection(listedIds: readonly string[], key: string, limit: number) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const current = selection?.key === key ? selection : null;
  const allMatching = current?.allMatching ?? false;
  const isSelected = (id: string) => allMatching || (current?.ids.has(id) ?? false);
  const selectedIds = listedIds.filter(isSelected);
  const hasChosen = allMatching || Boolean(current?.ids.size);
  const hasLostAll = hasChosen && selectedIds.length === 0;
  if (hasLostAll) setSelection(null);
  const select = (ids: ReadonlySet<string>, anchor: string | null = null) =>
    setSelection({key, ids, anchor, allMatching: false});

  const toggle = (id: string, {range = false}: {range?: boolean} = {}) => {
    const from = current?.anchor ? listedIds.indexOf(current.anchor) : -1;
    const to = listedIds.indexOf(id);
    const ids = new Set(selectedIds);
    if (range && from >= 0 && to >= 0) {
      for (const rangeId of listedIds.slice(Math.min(from, to), Math.max(from, to) + 1))
        ids.add(rangeId);
    } else if (ids.delete(id)) {
      select(ids, id);
      return ids.size;
    } else ids.add(id);
    if (ids.size <= limit) select(ids, id);
    return ids.size;
  };

  return {
    isActive: current !== null && !hasLostAll,
    allMatching,
    selectedIds,
    isSelected,
    toggle,
    startEmpty: () => select(new Set()),
    selectAllMatching: () => setSelection({key, ids: new Set(), anchor: null, allMatching: true}),
    end: () => setSelection(null),
  };
}

export type RowSelection = ReturnType<typeof useRowSelection>;
