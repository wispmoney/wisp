import {Body, Controller, Get, Put} from '@nestjs/common';
import {
	type ReportingCurrency,
	type ReportingCurrencyUpdateRequest,
	reportingCurrencyUpdateRequestSchema,
} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {ReportingCurrencyService} from '../amount-conversion/reporting-currency.service';

@Controller('reporting-currency')
export class ReportingCurrencyController {
	constructor(private readonly reportingCurrencyService: ReportingCurrencyService) {}

	@Get()
	get(@CurrentAccount() account: Account): Promise<ReportingCurrency> {
		return this.reportingCurrencyService.get(account.id);
	}

	@Put()
	choose(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(reportingCurrencyUpdateRequestSchema)) body: ReportingCurrencyUpdateRequest,
	): Promise<ReportingCurrency> {
		return this.reportingCurrencyService.choose(account.id, body.currency);
	}
}
