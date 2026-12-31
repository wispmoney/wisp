import {Between, EntityManager, FindOperator} from 'typeorm';

import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {isPendingStatus} from '@modules/banking/bank-transaction-row-rules';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {
	MATCH_WINDOW_DAYS,
	MatchExistingRow,
	matchDay,
	storedMatchCandidate,
} from '@modules/banking/transactions/bank-transaction-matcher';

import {NormalizedRow} from '../parsers/parse-result';

export type StoredMatchRow = Pick<
	BankTransaction,
	| 'id'
	| 'createdAt'
	| 'amount'
	| 'currency'
	| 'bookingDate'
	| 'valueDate'
	| 'balanceAfterAmount'
	| 'entryReference'
	| 'counterpartyName'
	| 'description'
	| 'importId'
	| 'statementNumbering'
>;

export type StoredCandidate = MatchExistingRow & {isPending: boolean};

export async function findMatchCandidates(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	rows: readonly NormalizedRow[],
	numbering: string | null = null,
): Promise<StoredCandidate[]> {
	const window = matchWindow(rows);
	if (!window) return [];
	const existing = await manager.getRepository(BankTransaction).find({
		select: {
			id: true,
			amount: true,
			currency: true,
			bookingDate: true,
			valueDate: true,
			balanceAfterAmount: true,
			entryReference: true,
			counterpartyName: true,
			description: true,
			transactionDate: true,
			createdAt: true,
			importId: true,
			statementNumbering: true,
			transactionStatus: true,
		},
		where: window.where.map((dates) => ({
			bankAccountId,
			bankAccount: {bankConnection: {accountId: ownerId}},
			...dates,
		})),
		order: {createdAt: 'ASC', id: 'ASC'},
	});
	// PostgreSQL: a timestamp keeps the microseconds that order the rows one write stored; read back as a Date it
	// keeps milliseconds.
	return existing
		.map((row, rank) => ({...row, createdAt: new Date(rank)}))
		.filter(window.contains)
		.map((row) => ({...toMatchCandidate(row, numbering), isPending: isPendingStatus(row.transactionStatus)}));
}

type MatchWindow = {
	where: Array<Partial<Record<'bookingDate' | 'valueDate' | 'transactionDate', FindOperator<string>>>>;
	contains: (row: Pick<BankTransaction, 'bookingDate' | 'valueDate' | 'transactionDate'>) => boolean;
};

/** PostgreSQL: `date` holds every day a `YYYY-MM-DD` string can write, 0001-01-01 to 9999-12-31. */
const FIRST_DAY = '0001-01-01';
const LAST_DAY = '9999-12-31';

export function matchWindow(rows: readonly NormalizedRow[]): MatchWindow | null {
	const days = rows.flatMap((row) => matchDay(row) ?? []).sort();
	if (days.length === 0) return null;
	const shifted = addDays(days[0], -MATCH_WINDOW_DAYS);
	const from = /^\d{4}-/.test(shifted) && shifted > FIRST_DAY ? shifted : FIRST_DAY;
	const later = addDays(days.at(-1)!, MATCH_WINDOW_DAYS);
	const to = /^\d{4}-/.test(later) && later < LAST_DAY ? later : LAST_DAY;
	return {
		where: [{bookingDate: Between(from, to)}, {valueDate: Between(from, to)}, {transactionDate: Between(from, to)}],
		contains: ({bookingDate, valueDate, transactionDate}) => {
			const day = bookingDate ?? valueDate ?? transactionDate;
			return day !== null && day >= from && day <= to;
		},
	};
}

export function toMatchCandidate(row: StoredMatchRow, numbering: string | null): MatchExistingRow {
	return {
		...storedMatchCandidate(row),
		sameNumbering:
			row.importId !== null &&
			(numbering === null || row.statementNumbering === null || row.statementNumbering === numbering),
	};
}
