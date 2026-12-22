import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {AiUsageModule} from '@core/anthropic/ai-usage.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {RedisModule} from '@core/redis/redis.module';
import {BankingModule} from '@modules/banking/banking.module';

import {BankImportUploadQueue} from './api/bank-import-upload-queue';
import {BankImportController} from './api/bank-import.controller';
import {BANK_COVERAGE_DIGEST_QUEUE} from './bank-coverage-digest-queue.constants';
import {BankCoverageDigestProcessor} from './bank-coverage-digest.processor';
import {BankCoverageDigestService} from './bank-coverage-digest.service';
import {BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';
import {BankImportLayoutMiss} from './bank-import-layout-miss.entity';
import {BankImportLayoutProposal} from './bank-import-layout-proposal.entity';
import {BankImportLayout} from './bank-import-layout.entity';
import {BankImportLayoutService} from './bank-import-layout.service';
import {BankImport} from './bank-import.entity';
import {BankImportService} from './bank-import.service';
import {BankRequest} from './bank-request.entity';
import {BankRequestService} from './bank-request.service';
import {ExistingImportActionsService} from './existing-import-actions.service';
import {ImportedRowRecordsService} from './imported-row-records.service';
import {LayoutMapper} from './mapper/layout-mapper';
import {ParseRunnerService} from './runner/parse-runner.service';
import {StatementPlacementService} from './statement-placement.service';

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
