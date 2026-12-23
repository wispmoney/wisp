import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {AiUsageModule} from '@core/anthropic/ai-usage.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {RedisModule} from '@core/redis/redis.module';
import {BankingModule} from '@modules/banking/banking.module';

import {BankImportUploadQueue} from './api/bank-import-upload-queue';
import {BankImportController} from './api/bank-import.controller';
import {BANK_COVERAGE_DIGEST_QUEUE} from './bank-requests/bank-coverage-digest-queue.constants';
import {BankCoverageDigestProcessor} from './bank-requests/bank-coverage-digest.processor';
import {BankCoverageDigestService} from './bank-requests/bank-coverage-digest.service';
import {BankRequest} from './bank-requests/bank-request.entity';
import {BankRequestService} from './bank-requests/bank-request.service';
import {BankImportDoubtfulRow} from './importing/bank-import-doubtful-row.entity';
import {BankImport} from './importing/bank-import.entity';
import {BankImportService} from './importing/bank-import.service';
import {ExistingImportActionsService} from './importing/existing-import-actions.service';
import {ImportedRowRecordsService} from './importing/imported-row-records.service';
import {StatementPlacementService} from './importing/statement-placement.service';
import {ParseRunnerService} from './runner/parse-runner.service';
import {BankImportLayoutMiss} from './saved-layouts/bank-import-layout-miss.entity';
import {BankImportLayoutProposal} from './saved-layouts/bank-import-layout-proposal.entity';
import {BankImportLayout} from './saved-layouts/bank-import-layout.entity';
import {BankImportLayoutService} from './saved-layouts/bank-import-layout.service';
import {LayoutMapper} from './saved-layouts/mapper/layout-mapper';

@Module({
	imports: [
		TypeOrmModule.forFeature([
			BankImport,
			BankImportDoubtfulRow,
			BankImportLayout,
			BankImportLayoutMiss,
			BankImportLayoutProposal,
			BankRequest,
		]),
		AiUsageModule,
		BullModule.registerQueue({name: BANK_COVERAGE_DIGEST_QUEUE}),
		BankingModule,
		OperatorAlertModule,
		RedisModule,
	],
	providers: [
		BankImportService,
		BankImportLayoutService,
		ExistingImportActionsService,
		ImportedRowRecordsService,
		LayoutMapper,
		ParseRunnerService,
		BankImportUploadQueue,
		BankRequestService,
		BankCoverageDigestService,
		BankCoverageDigestProcessor,
		StatementPlacementService,
	],
	controllers: [BankImportController],
})
export class FileImportModule {}
