export type ToDoRow =
  | {kind: 'check'; count: number}
  | {kind: 'install'}
  | {kind: 'setup'; done: number; total: number; next: string};

export const IMPORT_STEP = 'Import a statement';

export function setupSteps({hasData, toCheck}: {hasData: boolean; toCheck: number}) {
  return [
    {label: IMPORT_STEP, done: hasData},
    {label: 'Check your categories', done: hasData && toCheck === 0},
  ];
}

export function toDoRows({
  hasData,
  toCheck,
  install = false,
}: {
  hasData: boolean;
  toCheck: number;
  install?: boolean;
}): ToDoRow[] {
  const rows: ToDoRow[] = [];
  if (toCheck > 0) rows.push({kind: 'check', count: toCheck});
  if (install && hasData) rows.push({kind: 'install'});
  const steps = setupSteps({hasData, toCheck});
  const next = steps.find((step) => !step.done);
  if (next)
    rows.push({
      kind: 'setup',
      done: steps.filter((step) => step.done).length,
      total: steps.length,
      next: next.label.toLowerCase(),
    });
  return rows;
}
