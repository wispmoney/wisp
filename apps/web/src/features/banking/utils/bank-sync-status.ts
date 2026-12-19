import {type BankConnection, CONSENT_ENDING_SOON_MS, SYNC_BROKEN_AFTER_MS} from '@wisp/contracts';

function isPastTimestamp(value: string | null | undefined, now = Date.now()): boolean {
  if (!value) return true;

  const timestamp = Date.parse(value);
  return !Number.isFinite(timestamp) || timestamp <= now;
}

export const FILE_CONNECTION_PROVIDER = 'file';

export function isFileConnection(connection: Pick<BankConnection, 'provider'>) {
  return connection.provider === FILE_CONNECTION_PROVIDER;
}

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

type AutomaticSyncProblem = {
  title: string;
  description: string;
};

function getAutomaticSyncProblem(
  status: BankConnection['syncStatus'],
  error: string | null,
): AutomaticSyncProblem | null {
  switch (status) {
    case 'RATE_LIMITED':
      return {
        title: 'Automatic sync is rate-limited',
        description: 'The bank is temporarily limiting background access.',
      };
    case 'EXPIRED':
      return {
        title: 'Reconnection required',
        description: 'Consent expired. Reconnect this bank to resume automatic sync.',
      };
    case 'FAILED':
      return {
        title: 'Automatic sync needs attention',
        description: error || 'Trying again in the background.',
      };
    case 'PARTIAL':
      return {
        title: 'Automatic sync is partial',
        description: error || "Wisp couldn't sync some of this bank's data.",
      };
    default:
      return null;
  }
}

// apps/web/docs/product-ui-rules.md, "Density and copy": a sync problem shows once its owner is emailed.
function isSyncBroken(connection: BankConnection, now = Date.now()) {
  const lastSuccess = connection.lastSuccessfulSyncAt ?? connection.createdAt;
  return now - Date.parse(lastSuccess) >= SYNC_BROKEN_AFTER_MS;
}

export function getAutomaticSyncProblemForConnection(
  connection: BankConnection,
): AutomaticSyncProblem | null {
  if (!isConnectedBank(connection) || isFileConnection(connection)) return null;
  if (isReauthorizationRequired(connection)) {
    return getAutomaticSyncProblem('EXPIRED', connection.lastSyncError);
  }
  if (!isSyncBroken(connection)) return null;
  return getAutomaticSyncProblem(connection.syncStatus, connection.lastSyncError);
}

export function isInRateLimitCooldown(connection: BankConnection, now = Date.now()) {
  if (connection.syncStatus !== 'RATE_LIMITED' || !connection.nextSyncAt) return false;
  return Date.parse(connection.nextSyncAt) > now;
}
