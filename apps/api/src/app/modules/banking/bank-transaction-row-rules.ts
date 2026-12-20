import type {BankTransactionCashFlowTreatment, BankTransactionDirection} from '@wisp/contracts';
import {type FindOptionsWhere, Raw} from 'typeorm';

import {
	BANK_TRANSACTION_CASH_FLOW_TREATMENTS,
	BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
} from './bank-transaction-financial-event';
import type {BankTransaction} from './bank-transaction.entity';

export const PENDING_STATUS = 'PDNG';
const INTERNAL_EVENT_TYPES: readonly string[] = Object.values(BANK_TRANSACTION_FINANCIAL_EVENT_TYPES);
const INTERNAL_EVENT_TYPES_SQL = INTERNAL_EVENT_TYPES.map((type) => `'${type}'`).join(', ');

export const sqlColumn = (alias: string | undefined, name: string) => (alias ? `${alias}."${name}"` : `"${name}"`);

export type InternalMovementEvidence = Partial<Pick<BankTransaction, 'financialEventType' | 'ownTransferEvidence'>>;

export function isFinancialEvent({financialEventType}: {financialEventType?: string | null}): boolean {
	return INTERNAL_EVENT_TYPES.includes(financialEventType ?? '');
}

export function isInternalMovement(row: InternalMovementEvidence): boolean {
	return isFinancialEvent(row) || row.ownTransferEvidence != null;
}

// PostgreSQL: `NOT (NULL OR FALSE)` is NULL, and a NULL condition drops the row.
const sqlFinancialEventType = (column: string) => `((${column} IN (${INTERNAL_EVENT_TYPES_SQL})) IS TRUE)`;

export function sqlFinancialEvent(alias?: string): string {
	return sqlFinancialEventType(sqlColumn(alias, 'financialEventType'));
}

export function noFinancialEventCriteria(): FindOptionsWhere<BankTransaction> {
	return {financialEventType: Raw((column) => `NOT ${sqlFinancialEventType(column)}`)};
}

export function sqlInternalMovement(alias?: string): string {
	return `(${sqlFinancialEvent(alias)} OR ${sqlColumn(alias, 'ownTransferEvidence')} IS NOT NULL)`;
}

export function getBankTransactionCashFlowTreatment(
	row: InternalMovementEvidence,
	direction: BankTransactionDirection,
): BankTransactionCashFlowTreatment {
	return isInternalMovement(row) ? BANK_TRANSACTION_CASH_FLOW_TREATMENTS.INTERNAL : direction;
}

export function isPendingStatus(status: string | null | undefined): boolean {
	return status?.trim().toUpperCase() === PENDING_STATUS;
}

export function sqlPendingStatus(status: string): string {
	return `(UPPER(BTRIM(COALESCE(${status}, ''))) = '${PENDING_STATUS}')`;
}

export function notPendingCriteria(): FindOptionsWhere<BankTransaction> {
	return {transactionStatus: Raw((column) => `NOT ${sqlPendingStatus(column)}`)};
}

export function sqlPending(alias?: string): string {
	return sqlPendingStatus(sqlColumn(alias, 'transactionStatus'));
}

export function sqlHiddenAccount(bankAccountAlias: string): string {
	return `(${sqlColumn(bankAccountAlias, 'isHidden')})`;
}
