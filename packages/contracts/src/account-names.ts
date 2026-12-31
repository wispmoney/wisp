import {endOfNumber} from './account-numbers.js';
import type {BankAccount} from './connections.js';

export const DOT = '\u00a0· ';

type NameSources = Pick<BankAccount, 'alias' | 'details' | 'name' | 'cashAccountType'>;

type NamedAccount = NameSources & Pick<BankAccount, 'id' | 'bankName' | 'currency' | 'maskedIdentifier'>;

// Enable Banking: an account's name from the bank is often just the holder's name.
export const realAccountName = ({alias, details, name, cashAccountType}: NameSources) =>
	alias?.trim() || details?.trim() || name?.trim() || formatAccountType(cashAccountType) || 'Bank account';

const bankOf = ({bankName}: NamedAccount) => bankName?.trim();
export const accountTypeBesideName = (account: NameSources) => {
	const type = formatAccountType(account.cashAccountType);
	return type === realAccountName(account) ? null : type;
};
const DETAILS = [bankOf, ({currency}: NamedAccount) => currency, accountTypeBesideName, lastDigits];
const nameKey = (account: NamedAccount) => realAccountName(account).toLowerCase();

/**
 * Each account's name by its id. Accounts that share a name also get what tells them apart, as little as needed: the
 * bank before the name, then the currency, the type and the last digits after it. `written` changes how the name
 * itself is written, never which accounts share it.
 */
export function realAccountNames(accounts: readonly NamedAccount[], written = (name: string) => name) {
	const tellApart = (account: NamedAccount) => {
		let alike = accounts.filter((other) => nameKey(other) === nameKey(account));
		const needed = DETAILS.filter((detail) => {
			const same = alike.filter((other) => detail(other) === detail(account));
			const differs = same.length < alike.length;
			alike = same;
			return differs;
		});
		const shown = (detail: (typeof DETAILS)[number]) => needed.includes(detail) && detail(account);
		return [
			shown(bankOf),
			written(realAccountName(account)),
			...DETAILS.filter((detail) => detail !== bankOf).map(shown),
		]
			.filter(Boolean)
			.join(DOT);
	};
	return new Map(accounts.map((account) => [account.id, tellApart(account)]));
}

export function lastDigits({maskedIdentifier}: Pick<BankAccount, 'maskedIdentifier'>) {
	return maskedIdentifier && /[0-9A-Za-z]/.test(maskedIdentifier) ? endOfNumber(maskedIdentifier) : null;
}

export function formatAccountType(value: string | null) {
	if (!value?.trim()) return null;
	const normalized = value.toUpperCase();
	if (normalized === 'CACC') return 'Current account';
	if (normalized === 'SVGS') return 'Savings';
	if (normalized === 'CARD') return 'Card';
	return formatBankingWords(value);
}

function formatBankingWords(value: string) {
	return value
		.toLowerCase()
		.split(/[_-]+/)
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' ');
}
