import {Body, Controller, Post} from '@nestjs/common';
import type {TestBankDataResponse} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {TestDataService} from '../test-data.service';
import {TestBankDataDto} from './test-bank-data.dto';

@Controller('test-data')
export class TestDataController {
	constructor(private readonly testData: TestDataService) {}

	@Post('bank-connections')
	createBankData(@CurrentAccount() account: Account, @Body() dto: TestBankDataDto): Promise<TestBankDataResponse> {
		return this.testData.createBankData(account.id, dto);
	}
}
