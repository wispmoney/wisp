import type {BankImportAccountLastDay, BankImportClosingBalance} from './bank-import.entity';
import type {ClosingBalance} from './statement-chain';

export type GroupAccount = {
	bankAccountId: string;
	created: boolean;
	fromFiles: boolean;
	closingBalances: readonly ClosingBalance[];
	lastDay: string | null;
};

export function recordedAccounts(groups: readonly GroupAccount[]): {
	bankAccountIds: string[];
	createdBankAccountIds: string[];
	closingBalances: BankImportClosingBalance[];
	accountLastDays: BankImportAccountLastDay[];
} {
	const closing = new Map<string, BankImportClosingBalance>();
	const lastDays = new Map<string, string>();
	for (const {bankAccountId, lastDay} of groups) {
		const known = lastDays.get(bankAccountId);
		if (lastDay && (!known || lastDay > known)) lastDays.set(bankAccountId, lastDay);
	}
	for (const {bankAccountId, fromFiles, closingBalances} of groups) {
		if (!fromFiles) continue;
		for (const balance of closingBalances) {
			const key = `${bankAccountId} ${balance.date}`;
			if (!closing.has(key)) closing.set(key, {bankAccountId, ...balance});
		}
	}
	return {
		bankAccountIds: [...new Set(groups.map(({bankAccountId}) => bankAccountId))],
		createdBankAccountIds: [
			...new Set(groups.filter(({created}) => created).map(({bankAccountId}) => bankAccountId)),
		],
		closingBalances: [...closing.values()],
		accountLastDays: [...lastDays].map(([bankAccountId, date]) => ({bankAccountId, date})),
	};
}
