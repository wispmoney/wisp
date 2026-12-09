import type {BankImportAccountLastDay, BankImportClosingBalance} from './bank-import.entity';
import type {StatementBalance} from './parsers/parse-result';

export type GroupAccount = {
	bankAccountId: string;
	created: boolean;
	/** An imported-files account, which takes its balance from its files. */
	fromFiles: boolean;
	closingBalance: StatementBalance | null;
	/** The group's newest booking date; null when no row has one. */
	lastDay: string | null;
};

/**
 * Two groups of one drop can reach one account (a statement found by its IBAN and one the owner routed there); the
 * account then keeps the newest closing balance either states, the first group's on a tie, and the newer last day.
 */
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
