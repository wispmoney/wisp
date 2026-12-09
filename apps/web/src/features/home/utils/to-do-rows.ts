export type ToDoRow =
  | {kind: 'check'; count: number}
  | {kind: 'waiting'; count: number; until: string; last: string}
  | {kind: 'import'; bankAccountId: string; name: string; days: number}
  | {kind: 'install'}
  | {kind: 'setup'; done: number; total: number; next: SetupStep};

type SetupStep = {label: string; done: boolean; to?: '/settings/notifications'};

export const IMPORT_STEP = 'Import a statement';
const REMINDER_STEP = 'Set an import reminder';

/**
 * The first-run steps. The reminder step is left out where nothing can be reminded, and for accounts made before it
 * existed: `reminderSet` is undefined then.
 */
export function setupSteps({
  hasData,
  uncategorized,
  reminderSet,
}: {
  hasData: boolean;
  uncategorized: number;
  reminderSet?: boolean;
}): SetupStep[] {
  return [
    {label: IMPORT_STEP, done: hasData},
    {label: 'Categorize transactions', done: hasData && uncategorized === 0},
    ...(reminderSet === undefined
      ? []
      : [{label: REMINDER_STEP, done: reminderSet, to: '/settings/notifications' as const}]),
  ];
}

export function toDoRows({
  hasData,
  uncategorized,
  install = false,
  outOfDate = [],
  waiting,
  reminderSet,
}: {
  hasData: boolean;
  uncategorized: number;
  /** Rows past the AI allowance and the day the first of them are categorized. */
  waiting?: {count: number; until: string | null; last: string | null};
  install?: boolean;
  /** Imported accounts whose newest import is too old, oldest account first, with that import's age in days. */
  outOfDate?: {bankAccountId: string; name: string; days: number}[];
  reminderSet?: boolean;
}): ToDoRow[] {
  const rows: ToDoRow[] = [];
  if (uncategorized > 0) rows.push({kind: 'check', count: uncategorized});
  if (waiting?.until)
    rows.push({
      kind: 'waiting',
      count: waiting.count,
      until: waiting.until,
      last: waiting.last ?? waiting.until,
    });
  for (const account of outOfDate) rows.push({kind: 'import', ...account});
  if (install && hasData) rows.push({kind: 'install'});
  const steps = setupSteps({hasData, uncategorized, reminderSet});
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
