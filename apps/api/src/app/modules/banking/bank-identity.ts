import {bankNameKey, bankNameSpelling} from '@wisp/contracts';
import {FindOperator, Like} from 'typeorm';

import type {BankAccount} from './bank-account.entity';
import type {BankConnection} from './bank-connection.entity';
import type {BankTransaction} from './bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';

export type BankIdentity = string & {readonly __brand: 'BankIdentity'};

const NAME_PREFIX = 'name:';
const BIC_PREFIX = 'bic:';

export function nameBankIdentity(name: string): BankIdentity {
	return `${NAME_PREFIX}${bankNameKey(name)}` as BankIdentity;
}

export function namedBank(name: string): {bankIdentity: BankIdentity; bankName: string} {
	return {bankIdentity: nameBankIdentity(name), bankName: bankNameSpelling(name)};
}

// ISO 9362: an institution BIC is institution, country and location codes, without the branch.
const INSTITUTION_BIC = /^[A-Z]{6}[A-Z0-9]{2}$/;

export function bicBankIdentity(bic: string): BankIdentity {
	if (!INSTITUTION_BIC.test(bic)) throw new Error('Not an institution BIC');
	return `${BIC_PREFIX}${bic}` as BankIdentity;
}

function isNameIdentity(identity: BankIdentity): boolean {
	return identity.startsWith(NAME_PREFIX);
}

export function identityBankName(identity: BankIdentity | null): string | null {
	return identity && isNameIdentity(identity) ? identity.slice(NAME_PREFIX.length) : null;
}

// ISO 9362: the country is the fifth and sixth characters.
function identityBicCountry(identity: BankIdentity | null): string | null {
	return identity?.startsWith(BIC_PREFIX) ? identity.slice(BIC_PREFIX.length).slice(4, 6) : null;
}

export function namedBankIdentities(): FindOperator<BankIdentity> {
	return Like(`${NAME_PREFIX}%` as BankIdentity);
}

export function strongerBankIdentity(left: BankIdentity | null, right: BankIdentity | null): BankIdentity | null {
	if (left === null || right === null) return left ?? right;
	const leftIsName = isNameIdentity(left);
	if (leftIsName !== isNameIdentity(right)) return leftIsName ? left : right;
	return left <= right ? left : right;
}

export function differentBanks(left: BankIdentity | null, right: BankIdentity | null): boolean {
	if (left === null || right === null || left === right) return false;
	return isNameIdentity(left) === isNameIdentity(right);
}

const FILE_BANK_ACCOUNT_PREFIX = 'file-bank:';

export function fileBankAccountId(bank: string, currency: string): string {
	return `${FILE_BANK_ACCOUNT_PREFIX}${bank}:${currency}`;
}

export function fileAccountBank({
	providerAccountId,
	currency,
}: Pick<BankAccount, 'providerAccountId' | 'currency'>): string | null {
	const suffix = `:${currency}`;
	return providerAccountId.startsWith(FILE_BANK_ACCOUNT_PREFIX) && providerAccountId.endsWith(suffix)
		? providerAccountId.slice(FILE_BANK_ACCOUNT_PREFIX.length, -suffix.length)
		: null;
}

export function accountBank(
	account: Pick<BankAccount, 'bankName' | 'providerAccountId' | 'currency'> & {
		bankConnection: Pick<BankConnection, 'provider' | 'aspspName'>;
	},
): string | null {
	if (account.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE) {
		return bankNameSpelling(account.bankConnection.aspspName);
	}
	const createdUnder = fileAccountBank(account);
	return account.bankName ?? (createdUnder === null ? null : bankNameSpelling(createdUnder));
}

export function accountBankCountry(
	account: Pick<BankAccount, 'bankIdentity' | 'iban'> & {
		bankConnection: Pick<BankConnection, 'provider' | 'aspspCountry'>;
	},
): string | null {
	if (account.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE) return account.bankConnection.aspspCountry;
	return account.iban?.slice(0, 2).toUpperCase() ?? identityBicCountry(account.bankIdentity);
}

export type AccountBankColumns = {
	bankProvider: BankConnection['provider'];
	bankConnectionName: BankConnection['aspspName'];
	storedBankName: BankAccount['bankName'];
	bankProviderAccountId: BankAccount['providerAccountId'];
	bankCurrency: BankAccount['currency'];
};

export function sqlAccountBankColumns(account: string, connection: string): string {
	return `${connection}."provider" AS "bankProvider", ${connection}."aspspName" AS "bankConnectionName", ${account}."bankName" AS "storedBankName", ${account}."providerAccountId" AS "bankProviderAccountId", ${account}."currency" AS "bankCurrency"`;
}

export function columnsAccountBank(columns: AccountBankColumns): string | null {
	return accountBank({
		bankName: columns.storedBankName,
		providerAccountId: columns.bankProviderAccountId,
		currency: columns.bankCurrency,
		bankConnection: {provider: columns.bankProvider, aspspName: columns.bankConnectionName},
	});
}

export function transactionBank({bankAccount}: Pick<BankTransaction, 'bankAccount'>): string | null {
	return bankAccount?.bankConnection ? accountBank(bankAccount) : null;
}
