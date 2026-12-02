export type ToDoRow =
  | {kind: 'check'; count: number}
  | {kind: 'import'; bankAccountId: string; name: string; days: number}
  | {kind: 'install'}
  | {kind: 'setup'; done: number; total: number; next: SetupStep};

export type SetupStep = {label: string; done: boolean; to?: '/settings/notifications'};

export const IMPORT_STEP = 'Import a statement';
export const REMINDER_STEP = 'Set an import reminder';

/**
 * The first-run steps. The reminder step is left out where nothing can be reminded: `reminderSet` is undefined while
 * file import is off, or once the owner has data but no imported account.
 */
export function setupSteps({
  hasData,
  toCheck,
  reminderSet,
}: {
  hasData: boolean;
  toCheck: number;
  reminderSet?: boolean;
}): SetupStep[] {
  return [
    {label: IMPORT_STEP, done: hasData},
    {label: 'Check your categories', done: hasData && toCheck === 0},
    ...(reminderSet === undefined
      ? []
      : [{label: REMINDER_STEP, done: reminderSet, to: '/settings/notifications' as const}]),
  ];
}

export function toDoRows({
  hasData,
  toCheck,
  install = false,
  outOfDate = [],
  reminderSet,
}: {
  hasData: boolean;
  toCheck: number;
  install?: boolean;
  /** Imported accounts whose newest import is too old, oldest account first, with that import's age in days. */
  outOfDate?: {bankAccountId: string; name: string; days: number}[];
  reminderSet?: boolean;
}): ToDoRow[] {
  const rows: ToDoRow[] = [];
  if (toCheck > 0) rows.push({kind: 'check', count: toCheck});
  for (const account of outOfDate) rows.push({kind: 'import', ...account});
  if (install && hasData) rows.push({kind: 'install'});
  const steps = setupSteps({hasData, toCheck, reminderSet});
  const next = steps.find((step) => !step.done);
  if (next)
    rows.push({
      kind: 'setup',
      done: steps.filter((step) => step.done).length,
      total: steps.length,
      next,
    });
  return rows;
}
