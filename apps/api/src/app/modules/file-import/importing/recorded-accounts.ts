import type {StatementBalance} from '../parsers/parse-result';
import type {BankImportAccountLastDay, BankImportClosingBalance} from './bank-import.entity';

export type GroupAccount = {
	bankAccountId: string;
	created: boolean;
	fromFiles: boolean;
	closingBalance: StatementBalance | null;
	lastDay: string | null;
};

export function recordedAccounts(groups: readonly GroupAccount[]): {
	bankAccountIds: string[];
	createdBankAccountIds: string[];
	closingBalances: BankImportClosingBalance[];
	accountLastDays: BankImportAccountLastDay[];
} {
	const closing = new Map<string, StatementBalance>();
	const lastDays = new Map<string, string>();
	for (const {bankAccountId, lastDay} of groups) {
		const known = lastDays.get(bankAccountId);
		if (lastDay && (!known || lastDay > known)) lastDays.set(bankAccountId, lastDay);
	}
	for (const {bankAccountId, fromFiles, closingBalance} of groups) {
		if (!fromFiles || !closingBalance) continue;
		const newest = closing.get(bankAccountId);
		if (!newest || closingBalance.date > newest.date) closing.set(bankAccountId, closingBalance);
	}
	return {
		bankAccountIds: [...new Set(groups.map(({bankAccountId}) => bankAccountId))],
		createdBankAccountIds: [
			...new Set(groups.filter(({created}) => created).map(({bankAccountId}) => bankAccountId)),
		],
		closingBalances: [...closing].map(([bankAccountId, balance]) => ({bankAccountId, ...balance})),
		accountLastDays: [...lastDays].map(([bankAccountId, date]) => ({bankAccountId, date})),
	};
}
