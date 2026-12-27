import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {RedisModule} from '@core/redis/redis.module';
import {Account} from '@modules/account/account.entity';
import {AccountModule} from '@modules/account/account.module';
import {NotificationsModule} from '@modules/notifications/notifications.module';

import {BANK_CONNECTION_ALERT_QUEUE} from './alerts/bank-connection-alert-queue.constants';
import {BankConnectionAlertProcessor} from './alerts/bank-connection-alert.processor';
import {BankConnectionAlertService} from './alerts/bank-connection-alert.service';
import {PushAlertProcessor} from './alerts/push-alert.processor';
import {BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE} from './amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {BankTransactionAmountConversionProcessor} from './amount-conversion/bank-transaction-amount-conversion.processor';
import {BankTransactionAmountConversionQueueService} from './amount-conversion/bank-transaction-amount-conversion.queue.service';
import {BankTransactionAmountConversionService} from './amount-conversion/bank-transaction-amount-conversion.service';
import {BankTransactionFxRate} from './amount-conversion/bank-transaction-fx-rate.entity';
import {FxRateService} from './amount-conversion/fx-rate.service';
import {ReportingCurrencyService} from './amount-conversion/reporting-currency.service';
import {BankConnectionController} from './api/bank-connection.controller';
import {BankTransactionController} from './api/bank-transaction.controller';
import {McpController} from './api/mcp.controller';
import {MerchantController} from './api/merchant.controller';
import {RecurringSeriesController} from './api/recurring-series.controller';
import {ReportingCurrencyController} from './api/reporting-currency.controller';
import {TagController} from './api/tag.controller';
import {BankAccount} from './bank-account.entity';
import {BankConnection} from './bank-connection.entity';
import {BankLogoController} from './bank-logos/bank-logo.controller';
import {BankLogoService} from './bank-logos/bank-logo.service';
import {StoredBankLogo} from './bank-logos/stored-bank-logo.entity';
import {BankTransaction} from './bank-transaction.entity';
import {BankTransactionCategorizationModule} from './categorization/bank-transaction-categorization.module';
import {AspspCatalogService} from './connections/aspsp-catalog.service';
import {BankAccountJoinService} from './connections/bank-account-join.service';
import {BankAccountKeptApart} from './connections/bank-account-kept-apart.entity';
import {BankAccountSettingsService} from './connections/bank-account-settings.service';
import {BankAuthorizationService} from './connections/bank-authorization.service';
import {BankConnectionQueryService} from './connections/bank-connection-query.service';
import {BankConnectionRemovalService} from './connections/bank-connection-removal.service';
import {BankSyncCapabilityService} from './connections/bank-sync-capability.service';
import {BankingAuthorizationStateModule} from './connections/banking-authorization-state.module';
import {BankingConsentRevocationModule} from './connections/banking-consent-revocation.module';
import {CORRECTION_UNDO_QUEUE} from './corrections/correction-undo-queue.constants';
import {CorrectionUndoRow} from './corrections/correction-undo-row.entity';
import {CorrectionUndo} from './corrections/correction-undo.entity';
import {CorrectionUndoCleanupProcessor} from './corrections/correction-undo.processor';
import {CorrectionUndoService} from './corrections/correction-undo.service';
import {DerivedDataRefreshService} from './derived-data-refresh.service';
import {BankAccountJoinUndoRow} from './join-undo/bank-account-join-undo-row.entity';
import {BankAccountJoinUndo} from './join-undo/bank-account-join-undo.entity';
import {BankAccountJoinUndoService} from './join-undo/bank-account-join-undo.service';
import {McpReaderService} from './mcp/mcp-reader.service';
import {MerchantLogoModule} from './merchant-logos/merchant-logo.module';
import {OwnTransferService} from './own-transfer/own-transfer.service';
import {RecurringChangesService} from './recurring/recurring-changes.service';
import {RecurringContinuationUnlink} from './recurring/recurring-continuation-unlink.entity';
import {RecurringSeriesCancellation} from './recurring/recurring-series-cancellation.entity';
import {RecurringSeriesHide} from './recurring/recurring-series-hide.entity';
import {RecurringSeriesService} from './recurring/recurring-series.service';
import {RecurringSnapshot} from './recurring/recurring-snapshot.entity';
import {BalanceStretchService} from './reports/balance-stretch.service';
import {LastAccountSyncService} from './sync/last-account-sync.service';
import {BankTransactionSummaryService} from './reports/bank-transaction-summary.service';
import {DataCoverageService} from './reports/data-coverage.service';
import {MerchantSpendingService} from './reports/merchant-spending.service';
import {OneOffPurchaseService} from './reports/one-off-purchase.service';
import {ReportScopeService} from './reports/report-scope.service';
import {StandsOutService} from './reports/stands-out.service';
import {BankAccountBalance} from './sync/bank-account-balance.entity';
import {BankSyncRun} from './sync/bank-sync-run.entity';
import {BANK_CONNECTION_SYNC_QUEUE} from './sync/banking-sync-queue.constants';
import {BankingSyncQueueService} from './sync/banking-sync-queue.service';
import {BankingSyncProcessor} from './sync/banking-sync.processor';
import {BankingSyncService} from './sync/banking-sync.service';
import {BankTransactionTag} from './tags/bank-transaction-tag.entity';
import {Tag} from './tags/tag.entity';
import {TagService} from './tags/tag.service';
import {AccountHistoryModule} from './transactions/account-history.module';
import {BankTransactionHistoryService} from './transactions/bank-transaction-history.service';
import {BankTransactionService} from './transactions/bank-transaction.service';
import {BulkCategoryService} from './transactions/bulk-category.service';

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
			RecurringSeriesCancellation,
			RecurringContinuationUnlink,
			RecurringSnapshot,
			Tag,
			BankTransactionTag,
			CorrectionUndo,
			CorrectionUndoRow,
			BankAccountJoinUndo,
			BankAccountJoinUndoRow,
			StoredBankLogo,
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
		AccountHistoryModule,
		BankTransactionCategorizationModule,
		MerchantLogoModule,
		NotificationsModule,
	],
	providers: [
		AspspCatalogService,
		BankAccountJoinService,
		BankAccountJoinUndoService,
		BankAccountSettingsService,
		BankAuthorizationService,
		BankConnectionQueryService,
		BankConnectionRemovalService,
		BankSyncCapabilityService,
		BankLogoService,
		McpReaderService,
		BankingSyncService,
		BankingSyncQueueService,
		BankingSyncProcessor,
		BankTransactionService,
		BulkCategoryService,
		CorrectionUndoService,
		CorrectionUndoCleanupProcessor,
		BankTransactionSummaryService,
		DataCoverageService,
		ReportScopeService,
		BalanceStretchService,
		LastAccountSyncService,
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
		BankAccountSettingsService,
		BankSyncCapabilityService,
		BankTransactionAmountConversionService,
		BankTransactionService,
		ReportingCurrencyService,
		DerivedDataRefreshService,
		AccountHistoryModule,
		BankTransactionCategorizationModule,
		MerchantLogoModule,
		TagService,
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
