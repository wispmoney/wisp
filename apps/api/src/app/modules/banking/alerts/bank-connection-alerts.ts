import {type BankConnectionStatus, CONSENT_ENDING_SOON_MS, SYNC_BROKEN_AFTER_MS} from '@wisp/contracts';

import {BankConnection} from '../bank-connection.entity';
import {BANK_CONNECTION_STATUSES} from '../services/banking-sync.constants';

const CONSENT_FINAL_ALERT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const ALERTABLE_STATUSES: readonly BankConnectionStatus[] = [
	BANK_CONNECTION_STATUSES.AUTHORIZED,
	BANK_CONNECTION_STATUSES.EXPIRED,
];

export const BANK_CONNECTION_ALERTS = {
	CONSENT_EXPIRING: 'CONSENT_EXPIRING',
	CONSENT_FINAL: 'CONSENT_FINAL',
	SYNC_BROKEN: 'SYNC_BROKEN',
} as const;

export type BankConnectionAlert = (typeof BANK_CONNECTION_ALERTS)[keyof typeof BANK_CONNECTION_ALERTS];

export type PushAlertJob = {
	accountId: string;
	alert: {alert: BankConnectionAlert; connectionId: string; episode: string};
};

export type BankConnectionAlertState = Pick<
	BankConnection,
	'status' | 'consentValidUntil' | 'createdAt' | 'consentExpiringAlertFor' | 'consentFinalAlertFor' | 'syncAlertFor'
> & {lastSuccessfulSyncAt: Date | null};

export function getDueBankConnectionAlerts(connection: BankConnectionAlertState, now: Date): BankConnectionAlert[] {
	const alerts: BankConnectionAlert[] = [];
	const consentAlert = getDueConsentAlert(connection, now);
	if (consentAlert) alerts.push(consentAlert);
	if (isSyncAlertDue(connection, now)) alerts.push(BANK_CONNECTION_ALERTS.SYNC_BROKEN);
	return alerts;
}

export function alertEpisode(
	connection: Pick<BankConnectionAlertState, 'consentValidUntil' | 'createdAt' | 'lastSuccessfulSyncAt'>,
	alert: BankConnectionAlert,
): Date {
	return alert === BANK_CONNECTION_ALERTS.SYNC_BROKEN
		? (connection.lastSuccessfulSyncAt ?? connection.createdAt)
		: (connection.consentValidUntil as Date);
}

function getDueConsentAlert(connection: BankConnectionAlertState, now: Date): BankConnectionAlert | null {
	const {consentValidUntil} = connection;
	if (connection.status !== BANK_CONNECTION_STATUSES.AUTHORIZED || !consentValidUntil) return null;

	const remainingMs = consentValidUntil.getTime() - now.getTime();
	if (remainingMs <= 0 || remainingMs > CONSENT_ENDING_SOON_MS) return null;
	const isFinal = remainingMs <= CONSENT_FINAL_ALERT_WINDOW_MS;
	const sentFor = isFinal ? connection.consentFinalAlertFor : connection.consentExpiringAlertFor;
	if (isSameTime(sentFor, consentValidUntil)) return null;
	return isFinal ? BANK_CONNECTION_ALERTS.CONSENT_FINAL : BANK_CONNECTION_ALERTS.CONSENT_EXPIRING;
}

function isSyncAlertDue(connection: BankConnectionAlertState, now: Date): boolean {
	if (!ALERTABLE_STATUSES.includes(connection.status)) return false;
	const lastSuccess = alertEpisode(connection, BANK_CONNECTION_ALERTS.SYNC_BROKEN);
	if (now.getTime() - lastSuccess.getTime() < SYNC_BROKEN_AFTER_MS) return false;
	return !isSameTime(connection.syncAlertFor, lastSuccess);
}

function isSameTime(left: Date | null, right: Date): boolean {
	return left !== null && left.getTime() === right.getTime();
}
