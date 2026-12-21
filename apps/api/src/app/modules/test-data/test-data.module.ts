import {Module} from '@nestjs/common';

import {BankingModule} from '@modules/banking/banking.module';

import {TestDataController} from './api/test-data.controller';
import {TestDataService} from './test-data.service';

@Module({
	imports: [BankingModule],
	providers: [TestDataService],
	controllers: [TestDataController],
})
export class TestDataModule {}
