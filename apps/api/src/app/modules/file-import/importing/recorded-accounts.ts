import type {BankImportAccountLastDay, BankImportClosingBalance} from './bank-import.entity';
import type {ClosingBalance} from './statement-chain';

export type GroupAccount = {
	bankAccountId: string;
	created: boolean;
	isLinked: boolean;
	closingBalances: readonly ClosingBalance[];
	lastDay: string | null;
};

export function recordedAccounts(groups: readonly GroupAccount[]): {
	bankAccountIds: string[];
	createdBankAccountIds: string[];
	closingBalances: BankImportClosingBalance[];
	accountLastDays: BankImportAccountLastDay[];
} {
	const lastDays = new Map<string, string>();
	for (const {bankAccountId, lastDay} of groups) {
		const known = lastDays.get(bankAccountId);
		if (lastDay && (!known || lastDay > known)) lastDays.set(bankAccountId, lastDay);
	}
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
		accountLastDays: [...lastDays].map(([bankAccountId, date]) => ({bankAccountId, date})),
	};
}
