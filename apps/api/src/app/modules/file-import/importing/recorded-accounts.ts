import type {DateRange} from '@wisp/contracts';

import {laterDate} from '@core/time/days';

import type {BankImportAccountLastDay, BankImportClosingBalance} from './bank-import.entity';
import type {ClosingBalance} from './statement-chain';

export type GroupAccount = {
	bankAccountId: string;
	created: boolean;
	isLinked: boolean;
	closingBalances: readonly ClosingBalance[];
	fileDays: readonly DateRange[];
	lastDay: string | null;
};

export function recordedAccounts(groups: readonly GroupAccount[]): {
	bankAccountIds: string[];
	createdBankAccountIds: string[];
	closingBalances: BankImportClosingBalance[];
	accountLastDays: BankImportAccountLastDay[];
} {
	return {
		bankAccountIds: [...new Set(groups.map(({bankAccountId}) => bankAccountId))],
		createdBankAccountIds: [
			...new Set(groups.filter(({created}) => created).map(({bankAccountId}) => bankAccountId)),
		],
		// apps/api/docs/file-import.md, "Balances": of two closing balances on one day, the last one stored is the account's.
		closingBalances: [...groups].reverse().flatMap(({bankAccountId, isLinked, closingBalances}) =>
			closingBalances.map((closing) => ({
				bankAccountId,
				...closing,
				...(isLinked && {onlyPastDays: true as const}),
			})),
		),
		accountLastDays: joinLastDays(
			groups.flatMap(({bankAccountId, lastDay, fileDays}) =>
				lastDay ? [{bankAccountId, date: lastDay, files: [...fileDays]}] : [],
			),
		),
	};
}

export function joinLastDays(entries: readonly BankImportAccountLastDay[]): BankImportAccountLastDay[] {
	const byAccount = new Map<string, BankImportAccountLastDay>();
	for (const entry of entries) {
		const known = byAccount.get(entry.bankAccountId);
		if (!known) {
			byAccount.set(entry.bankAccountId, entry);
			continue;
		}
		const files = [...(known.files ?? []), ...(entry.files ?? [])];
		const pending = [...(known.pending ?? []), ...(entry.pending ?? [])];
		byAccount.set(entry.bankAccountId, {
			bankAccountId: entry.bankAccountId,
			date: laterDate(known.date, entry.date),
			...(files.length > 0 && {files}),
			...(pending.length > 0 && {pending}),
		});
	}
	return [...byAccount.values()];
}
