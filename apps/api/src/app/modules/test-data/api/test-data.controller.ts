import {Body, Controller, Post} from '@nestjs/common';
import {type TestBankDataRequest, type TestBankDataResponse, testBankDataRequestSchema} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {TestDataService} from '../test-data.service';

@Controller('test-data')
export class TestDataController {
	constructor(private readonly testData: TestDataService) {}

	@Post('bank-connections')
	createBankData(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(testBankDataRequestSchema)) dto: TestBankDataRequest,
	): Promise<TestBankDataResponse> {
		return this.testData.createBankData(account.id, dto);
	}
}
