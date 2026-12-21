import {Module} from '@nestjs/common';

import {RedisModule} from '@core/redis/redis.module';

import {FileAccountBalanceService} from '../connections/file-account-balance.service';
import {BankingConnectionLockService} from '../sync/banking-connection-lock.service';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {BankTransactionPersistenceService} from './bank-transaction-persistence.service';
import {ImportedRowRecordsRegistry} from './imported-row-records';

@Module({
	imports: [RedisModule],
	providers: [
		AccountHistoryWriterService,
		BankTransactionPersistenceService,
		BankingConnectionLockService,
		FileAccountBalanceService,
		ImportedRowRecordsRegistry,
	],
	exports: [
		AccountHistoryWriterService,
		BankTransactionPersistenceService,
		BankingConnectionLockService,
		FileAccountBalanceService,
		ImportedRowRecordsRegistry,
	],
})
export class AccountHistoryModule {}
