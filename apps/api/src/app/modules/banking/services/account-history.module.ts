import {Module} from '@nestjs/common';

import {RedisModule} from '@core/redis/redis.module';

import {AccountHistoryWriterService} from './account-history-writer.service';
import {BankTransactionPersistenceService} from './bank-transaction-persistence.service';
import {BankingConnectionLockService} from './banking-connection-lock.service';
import {FileAccountBalanceService} from './file-account-balance.service';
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
