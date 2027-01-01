import {Module} from '@nestjs/common';

import {BankingModule} from '@modules/banking/banking.module';
import {ExampleAnswersModule} from '@modules/example-answers/example-answers.module';

import {TestDataController} from './api/test-data.controller';
import {TestDataService} from './test-data.service';

@Module({
	imports: [BankingModule, ExampleAnswersModule],
	providers: [TestDataService],
	controllers: [TestDataController],
})
export class TestDataModule {}
