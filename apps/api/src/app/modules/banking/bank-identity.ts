import {bankNameKey, bankNameSpelling} from '@wisp/contracts';
import {FindOperator, Like} from 'typeorm';

import type {BankAccount} from './bank-account.entity';
import type {BankConnection} from './bank-connection.entity';
import type {BankTransaction} from './bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from './services/banking-sync.constants';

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

export function accountBank(
	account: Pick<BankAccount, 'bankIdentity' | 'bankName'>,
	connection: Pick<BankConnection, 'provider' | 'aspspName'>,
): string | null {
	if (connection.provider !== BANK_CONNECTION_PROVIDERS.FILE) return bankNameSpelling(connection.aspspName);
	return identityBankName(account.bankIdentity) === null ? null : account.bankName;
}

export function transactionBank({bankAccount}: Pick<BankTransaction, 'bankAccount'>): string | null {
	return bankAccount?.bankConnection ? accountBank(bankAccount, bankAccount.bankConnection) : null;
}
