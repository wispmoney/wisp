import {
  type BankConnection,
  CONSENT_ENDING_SOON_MS,
  FILE_CONNECTION_PROVIDER,
  SYNC_BROKEN_AFTER_MS,
} from '@wisp/contracts';

function isPastTimestamp(value: string | null | undefined, now = Date.now()): boolean {
  if (!value) return true;

  const timestamp = Date.parse(value);
  return !Number.isFinite(timestamp) || timestamp <= now;
}

export function isFileConnection(connection: Pick<BankConnection, 'provider'>) {
  return connection.provider === FILE_CONNECTION_PROVIDER;
}

export const newestSyncedConnection = (connections: readonly BankConnection[]) =>
  connections
    .filter((connection) => !isFileConnection(connection))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];

export function isConnectedBank(connection: BankConnection) {
  return connection.status === 'AUTHORIZED' || connection.status === 'EXPIRED';
}

export function isSyncInProgress(connection: BankConnection) {
  return connection.syncStatus === 'QUEUED' || connection.syncStatus === 'RUNNING';
}

export function isReauthorizationRequired(connection: BankConnection) {
  if (isFileConnection(connection)) return false;
  if (connection.status === 'EXPIRED' || connection.syncStatus === 'EXPIRED') return true;
  if (connection.status !== 'AUTHORIZED') return false;

  return isPastTimestamp(connection.consentValidUntil);
}

export function isConsentEndingSoon(connection: BankConnection) {
  if (
    isFileConnection(connection) ||
    connection.status !== 'AUTHORIZED' ||
    isReauthorizationRequired(connection)
  )
    return false;
  const timestamp = Date.parse(connection.consentValidUntil ?? '');
  return timestamp - Date.now() <= CONSENT_ENDING_SOON_MS;
}

const SYNC_PROBLEMS: Partial<Record<BankConnection['syncStatus'], string>> = {
  RATE_LIMITED: 'Automatic sync is rate-limited',
  FAILED: 'Sync failed',
  PARTIAL: 'Automatic sync is partial',
};

// apps/web/PRODUCT.md, "Where data comes from": a sync problem shows once its owner is emailed.
export function isSyncBroken(connection: BankConnection, now = Date.now()) {
  const lastSuccess = connection.lastSuccessfulSyncAt ?? connection.createdAt;
  return now - Date.parse(lastSuccess) >= SYNC_BROKEN_AFTER_MS;
}

export function getAutomaticSyncProblem(connection: BankConnection): string | null {
  if (!isConnectedBank(connection) || isFileConnection(connection)) return null;
  if (isReauthorizationRequired(connection)) return 'Access expired';
  return isSyncBroken(connection) ? (SYNC_PROBLEMS[connection.syncStatus] ?? null) : null;
}

export function isInRateLimitCooldown(connection: BankConnection, now = Date.now()) {
  if (connection.syncStatus !== 'RATE_LIMITED' || !connection.nextSyncAt) return false;
  return Date.parse(connection.nextSyncAt) > now;
}
