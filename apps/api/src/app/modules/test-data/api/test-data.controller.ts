import {Body, Controller, HttpCode, Post} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {type TestBankDataRequest, type TestBankDataResponse, testBankDataRequestSchema} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {Public} from '@modules/auth/decorators/public.decorator';
import {ExampleAnswersService} from '@modules/example-answers/example-answers.service';

import {TestDataService} from '../test-data.service';

@Controller('test-data')
export class TestDataController {
	constructor(
		private readonly testData: TestDataService,
		private readonly exampleAnswers: ExampleAnswersService,
	) {}

	@Post('bank-connections')
	createBankData(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(testBankDataRequestSchema)) dto: TestBankDataRequest,
	): Promise<TestBankDataResponse> {
		return this.testData.createBankData(account.id, dto);
	}

	@Public()
	@Post('example-answers')
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	@HttpCode(204)
	prepareExampleAnswers(): Promise<void> {
		return this.exampleAnswers.prepareIfDue();
	}
}
