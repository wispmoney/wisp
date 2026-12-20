import type {BankTransactionCashFlowTreatment, BankTransactionDirection} from '@wisp/contracts';

import {
	BANK_TRANSACTION_CASH_FLOW_TREATMENTS,
	BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
} from './bank-transaction-financial-event';
import type {BankTransaction} from './bank-transaction.entity';

const PENDING_STATUS = 'PDNG';
const INTERNAL_EVENT_TYPES: readonly string[] = Object.values(BANK_TRANSACTION_FINANCIAL_EVENT_TYPES);
const INTERNAL_EVENT_TYPES_SQL = INTERNAL_EVENT_TYPES.map((type) => `'${type}'`).join(', ');

export const sqlColumn = (alias: string | undefined, name: string) => (alias ? `${alias}."${name}"` : `"${name}"`);

export type InternalMovementEvidence = Partial<Pick<BankTransaction, 'financialEventType' | 'ownTransferEvidence'>>;

export function isInternalMovement({financialEventType, ownTransferEvidence}: InternalMovementEvidence): boolean {
	return INTERNAL_EVENT_TYPES.includes(financialEventType ?? '') || ownTransferEvidence != null;
}

// PostgreSQL: `NOT (NULL OR FALSE)` is NULL, and a NULL condition drops the row.
export function sqlFinancialEvent(alias?: string): string {
	return `((${sqlColumn(alias, 'financialEventType')} IN (${INTERNAL_EVENT_TYPES_SQL})) IS TRUE)`;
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

export function sqlPending(alias?: string): string {
	return sqlPendingStatus(sqlColumn(alias, 'transactionStatus'));
}

export function sqlHiddenAccount(bankAccountAlias: string): string {
	return `(${sqlColumn(bankAccountAlias, 'isHidden')})`;
}
