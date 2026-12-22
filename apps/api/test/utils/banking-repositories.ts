import {DataSource} from 'typeorm';

import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';

import {getApp} from '../setup/e2e.setup';

export function bankingRepositories() {
	const dataSource = getApp().get(DataSource);
	return {
		connectionRows: dataSource.getRepository(BankConnection),
		accountRows: dataSource.getRepository(BankAccount),
		transactionRows: dataSource.getRepository(BankTransaction),
		syncRuns: dataSource.getRepository(BankSyncRun),
		balanceRows: dataSource.getRepository(BankAccountBalance),
	};
}

export type BankingRepositories = ReturnType<typeof bankingRepositories>;
