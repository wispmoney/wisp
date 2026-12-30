import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {AiUsageModule} from '@core/anthropic/ai-usage.module';

import {BankTransaction} from '../bank-transaction.entity';
import {CorrectionSaveService} from '../corrections/correction-save.service';
import {AccountHistoryModule} from '../transactions/account-history.module';
import {BankTransactionCategorizationProcessor} from './bank-transaction-categorization.processor';
import {BANK_TRANSACTION_CATEGORIZATION_PROVIDER} from './bank-transaction-categorization.provider';
import {CategorizationContextLoader} from './categorization-context-loader.service';
import {CategorizationPipeline} from './categorization-pipeline.service';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from './categorization-queue.constants';
import {CategorizationRowStore} from './categorization-row-store.service';
import {CategorizationScheduler} from './categorization-scheduler.service';
import {AiLimitsService} from './limits/ai-limits.service';
import {BraveSearchBudget} from './limits/brave-search-budget.service';
import {BraveSearchMonth} from './limits/brave-search-month.entity';
import {ManualCategoryService} from './manual-category.service';
import {BraveWebSearchClient} from './providers/brave-web-search.client';
import {ClaudeBankTransactionCategorizationProvider} from './providers/claude-bank-transaction-categorization.provider';

@Module({
	imports: [
		AccountHistoryModule,
		AiUsageModule,
		BullModule.registerQueue({name: BANK_TRANSACTION_CATEGORIZATION_QUEUE}),
		TypeOrmModule.forFeature([BankTransaction, BraveSearchMonth]),
	],
	providers: [
		BraveWebSearchClient,
		ClaudeBankTransactionCategorizationProvider,
		{provide: BANK_TRANSACTION_CATEGORIZATION_PROVIDER, useExisting: ClaudeBankTransactionCategorizationProvider},
		AiLimitsService,
		BraveSearchBudget,
		CategorizationScheduler,
		CategorizationRowStore,
		CategorizationContextLoader,
		CorrectionSaveService,
		ManualCategoryService,
		CategorizationPipeline,
		BankTransactionCategorizationProcessor,
	],
	exports: [
		AiLimitsService,
		CategorizationScheduler,
		CorrectionSaveService,
		ManualCategoryService,
		ClaudeBankTransactionCategorizationProvider,
	],
})
export class BankTransactionCategorizationModule {}
