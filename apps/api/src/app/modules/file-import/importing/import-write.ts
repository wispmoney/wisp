import type {Account} from '@modules/account/account.entity';
import {AccountHistoryWriteBusyError} from '@modules/banking/errors/account-history-write-busy.error';
import type {
	AccountHistoryWrite,
	AccountHistoryWriteLocks,
	AccountHistoryWriterService,
} from '@modules/banking/transactions/account-history-writer.service';

import {BankImportRefusalError} from '../bank-import-refusal.error';

export async function writeImport<T>(
	accountHistoryWriter: AccountHistoryWriterService,
	ownerId: Account['id'],
	locks: AccountHistoryWriteLocks,
	work: (write: AccountHistoryWrite) => Promise<T>,
): Promise<T> {
	try {
		return await accountHistoryWriter.write(ownerId, locks, work);
	} catch (error) {
		if (error instanceof AccountHistoryWriteBusyError) throw new BankImportRefusalError('account_busy');
		throw error;
	}
}
