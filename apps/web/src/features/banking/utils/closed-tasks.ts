import type {ClosedTask, ClosedTaskRequest} from '@wisp/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;
const SYNC_REST_MS = DAY_MS;
const SUGGESTION_REST_MS = 30 * DAY_MS;

type OpenTask =
  Exclude<ClosedTaskRequest, {kind: 'waiting'}> | {kind: 'waiting'; until: string; last: string};

const subjectOf = (task: OpenTask | ClosedTask) => {
  if ('bankConnectionId' in task) return task.bankConnectionId;
  return 'bankAccountId' in task ? task.bankAccountId : null;
};

export function isTaskClosed(open: OpenTask, closedTasks: readonly ClosedTask[], now: number) {
  const closed = closedTasks.find(
    (task) => task.kind === open.kind && subjectOf(task) === subjectOf(open),
  );
  return closed !== undefined && !showsAgain(open, closed, now);
}

function showsAgain(open: OpenTask, closed: ClosedTask, now: number): boolean {
  const restedMs = now - Date.parse(closed.closedAt);
  if (open.kind === 'bankAccess' && closed.kind === 'bankAccess')
    return open.status !== closed.status || open.until !== closed.until;
  if (open.kind === 'syncFailing' && closed.kind === 'syncFailing')
    return open.lastSuccessfulSyncAt !== closed.lastSuccessfulSyncAt && restedMs >= SYNC_REST_MS;
  if (open.kind === 'statement' && closed.kind === 'statement') {
    const hasNewerDays = (open.coveredThrough ?? '') > (closed.coveredThrough ?? '');
    return hasNewerDays || (open.holdsBack && !closed.holdsBack);
  }
  if (open.kind === 'uncategorized' && closed.kind === 'uncategorized')
    return open.newestAt > closed.newestAt && restedMs >= SUGGESTION_REST_MS;
  if (open.kind === 'waiting' && closed.kind === 'waiting')
    return open.until > closed.last && restedMs >= SUGGESTION_REST_MS;
  return false;
}
