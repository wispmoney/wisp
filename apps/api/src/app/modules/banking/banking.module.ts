import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {
	BANK_CONNECTION_ALERT_QUEUE,
	BANK_CONNECTION_SYNC_QUEUE,
	BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
	CORRECTION_UNDO_QUEUE,
} from '@core/queue/queue.constants';
import {RedisModule} from '@core/redis/redis.module';
import {Account} from '@modules/account/account.entity';
import {AccountModule} from '@modules/account/account.module';
import {NotificationsModule} from '@modules/notifications/notifications.module';

import {BankConnectionAlertProcessor} from './alerts/bank-connection-alert.processor';
import {BankConnectionAlertService} from './alerts/bank-connection-alert.service';
import {PushAlertProcessor} from './alerts/push-alert.processor';
import {BankConnectionController} from './api/bank-connection.controller';
import {BankTransactionController} from './api/bank-transaction.controller';
import {McpController} from './api/mcp.controller';
import {MerchantController} from './api/merchant.controller';
import {RecurringSeriesController} from './api/recurring-series.controller';
import {ReportingCurrencyController} from './api/reporting-currency.controller';
import {TagController} from './api/tag.controller';
import {BankAccountBalance} from './bank-account-balance.entity';
import {BankAccountKeptApart} from './bank-account-kept-apart.entity';
import {BankAccount} from './bank-account.entity';
import {BankConnection} from './bank-connection.entity';
import {BankLogoController} from './bank-logos/bank-logo.controller';
import {BankLogoService} from './bank-logos/bank-logo.service';
import {BankSyncRun} from './bank-sync-run.entity';
import {BankTransactionFxRate} from './bank-transaction-fx-rate.entity';
import {BankTransaction} from './bank-transaction.entity';
import {BankTransactionCategorizationModule} from './categorization/bank-transaction-categorization.module';
import {CorrectionUndoRow} from './corrections/correction-undo-row.entity';
import {CorrectionUndo} from './corrections/correction-undo.entity';
import {CorrectionUndoCleanupProcessor} from './corrections/correction-undo.processor';
import {CorrectionUndoService} from './corrections/correction-undo.service';
import {MerchantLogoModule} from './merchant-logos/merchant-logo.module';
import {RecurringChangesService} from './recurring/recurring-changes.service';
import {RecurringContinuationUnlink} from './recurring/recurring-continuation-unlink.entity';
import {RecurringSeriesHide} from './recurring/recurring-series-hide.entity';
import {RecurringSeriesService} from './recurring/recurring-series.service';
import {RecurringSnapshot} from './recurring/recurring-snapshot.entity';
import {AccountHistoryWriterService} from './services/account-history-writer.service';
import {AspspCatalogService} from './services/aspsp-catalog.service';
import {BankAccountJoinService} from './services/bank-account-join.service';
import {BankAccountSettingsService} from './services/bank-account-settings.service';
import {BankAuthorizationService} from './services/bank-authorization.service';
import {BankConnectionQueryService} from './services/bank-connection-query.service';
import {BankConnectionRemovalService} from './services/bank-connection-removal.service';
import {BankSyncCapabilityService} from './services/bank-sync-capability.service';
import {BankTransactionAmountConversionProcessor} from './services/bank-transaction-amount-conversion.processor';
import {BankTransactionAmountConversionQueueService} from './services/bank-transaction-amount-conversion.queue.service';
import {BankTransactionAmountConversionService} from './services/bank-transaction-amount-conversion.service';
import {BankTransactionHistoryService} from './services/bank-transaction-history.service';
import {BankTransactionPersistenceService} from './services/bank-transaction-persistence.service';
import {BankTransactionSummaryService} from './services/bank-transaction-summary.service';
import {BankTransactionService} from './services/bank-transaction.service';
import {BankingAuthorizationStateModule} from './services/banking-authorization-state.module';
import {BankingConnectionLockService} from './services/banking-connection-lock.service';
import {BankingConsentRevocationModule} from './services/banking-consent-revocation.module';
import {BankingSyncQueueService} from './services/banking-sync-queue.service';
import {BankingSyncProcessor} from './services/banking-sync.processor';
import {BankingSyncService} from './services/banking-sync.service';
import {BulkCategoryService} from './services/bulk-category.service';
import {DataCoverageService} from './services/data-coverage.service';
import {DerivedDataRefreshService} from './services/derived-data-refresh.service';
import {FileAccountBalanceService} from './services/file-account-balance.service';
import {FxRateService} from './services/fx-rate.service';
import {ImportedRowRecordsRegistry} from './services/imported-row-records';
import {McpReaderService} from './services/mcp-reader.service';
import {MerchantSpendingService} from './services/merchant-spending.service';
import {OneOffPurchaseService} from './services/one-off-purchase.service';
import {OwnTransferService} from './services/own-transfer.service';
import {ReportingCurrencyService} from './services/reporting-currency.service';
import {StandsOutService} from './services/stands-out.service';
import {BankTransactionTag} from './tags/bank-transaction-tag.entity';
import {Tag} from './tags/tag.entity';
import {TagService} from './tags/tag.service';

@Module({
	imports: [
		TypeOrmModule.forFeature([
			Account,
			BankConnection,
			BankAccount,
			BankAccountKeptApart,
			BankSyncRun,
			BankAccountBalance,
			BankTransaction,
			BankTransactionFxRate,
			RecurringSeriesHide,
			RecurringContinuationUnlink,
			RecurringSnapshot,
			Tag,
			BankTransactionTag,
			CorrectionUndo,
			CorrectionUndoRow,
		]),
		BullModule.registerQueue({name: BANK_CONNECTION_SYNC_QUEUE}),
		BullModule.registerQueue({name: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE}),
		BullModule.registerQueue({name: BANK_CONNECTION_ALERT_QUEUE}),
		BullModule.registerQueue({name: CORRECTION_UNDO_QUEUE}),
		EmailModule,
		OperatorAlertModule,
		AccountModule,
		RedisModule,
		BankingAuthorizationStateModule,
		BankingConsentRevocationModule,
		BankTransactionCategorizationModule,
		MerchantLogoModule,
		NotificationsModule,
	],
	providers: [
		AccountHistoryWriterService,
		AspspCatalogService,
		BankAccountJoinService,
		BankAccountSettingsService,
		BankAuthorizationService,
		BankConnectionQueryService,
		FileAccountBalanceService,
		BankConnectionRemovalService,
		BankSyncCapabilityService,
		BankLogoService,
		McpReaderService,
		BankingConnectionLockService,
		BankTransactionPersistenceService,
		ImportedRowRecordsRegistry,
		BankingSyncService,
		BankingSyncQueueService,
		BankingSyncProcessor,
		BankTransactionService,
		BulkCategoryService,
		CorrectionUndoService,
		CorrectionUndoCleanupProcessor,
		BankTransactionSummaryService,
		DataCoverageService,
		BankTransactionHistoryService,
		MerchantSpendingService,
		OneOffPurchaseService,
		BankTransactionAmountConversionService,
		BankTransactionAmountConversionQueueService,
		BankTransactionAmountConversionProcessor,
		FxRateService,
		OwnTransferService,
		DerivedDataRefreshService,
		BankConnectionAlertService,
		BankConnectionAlertProcessor,
		PushAlertProcessor,
		RecurringChangesService,
		RecurringSeriesService,
		ReportingCurrencyService,
		StandsOutService,
		TagService,
	],
	exports: [
		AccountHistoryWriterService,
		BankSyncCapabilityService,
		BankTransactionPersistenceService,
		ImportedRowRecordsRegistry,
		FileAccountBalanceService,
		BankingConnectionLockService,
		ReportingCurrencyService,
		DerivedDataRefreshService,
		BankTransactionCategorizationModule,
		MerchantLogoModule,
	],
	controllers: [
		BankConnectionController,
		BankLogoController,
		BankTransactionController,
		MerchantController,
		RecurringSeriesController,
		ReportingCurrencyController,
		TagController,
		McpController,
	],
})
export class BankingModule {}
