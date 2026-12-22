import type {TestBankAccountInput} from '@wisp/contracts';

import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {type BankProvider, connectBank, synchronizeDue} from './bank-provider';
import {bankingRepositories} from './banking-repositories';
import {fetchedTransactions} from './banking-utils';

type SyncedAccount = TestBankAccountInput & {sent?: EnableBankingTransaction[]};

/** Connects a bank and syncs the rows it sends for each account; the ids come back in the order sent. */
export async function connectSyncedBank(provider: BankProvider, accounts: SyncedAccount[]) {
	const connected = await connectBank(provider, {accounts: accounts.map(({sent: _sent, ...account}) => account)});
	const {connection, bankAccounts} = connected;
	provider.getAccountTransactions.mockImplementation(async (providerAccountId) => {
		const index = bankAccounts.findIndex((bankAccount) => bankAccount.providerAccountId === providerAccountId);
		return fetchedTransactions(accounts[index]?.sent ?? []);
	});
	await synchronizeDue(connection.id);
	const idsOf = async (index: number) => {
		const rows = await bankingRepositories().transactionRows.findBy({bankAccountId: bankAccounts[index].id});
		return accounts[index].sent!.map(({providerTransactionId}) => {
			const row = rows.find((stored) => stored.providerTransactionId === providerTransactionId);
			if (!row) throw new Error(`The sync stored no row for ${providerTransactionId}.`);
			return row.id;
		});
	};
	return {...connected, idsOf};
}
