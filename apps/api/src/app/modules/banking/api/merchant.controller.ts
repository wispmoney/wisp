import {Controller, Get, Param, Query, UseInterceptors} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {
	type ListScopeQuery,
	type MerchantGroup,
	type MerchantGroupPeriodsQuery,
	type MerchantGroupsQuery,
	type MerchantGroupsResponse,
	type MerchantRankingQuery,
	type PeriodScopable,
	type ReportPeriodQuery,
	type ScopedMerchantGroupPeriods,
	type ScopedMerchantGroupsResponse,
	type ScopedMerchantRanking,
	listScopeQuerySchema,
	merchantGroupsQuerySchema,
	scopableCashFlowQuerySchema,
	scopableMerchantRankingQuerySchema,
} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {MerchantSpendingService} from '../reports/merchant-spending.service';
import {BROWSING_THROTTLE} from './constants/throttle.constants';
import {MerchantGroupIdPipe} from './pipes/merchant-group-id.pipe';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

@UseInterceptors(TotalsCurrencyInterceptor)
@Controller('merchants')
export class MerchantController {
	constructor(private readonly merchantSpendingService: MerchantSpendingService) {}

	@Get()
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	list(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(merchantGroupsQuerySchema)) query: MerchantGroupsQuery,
		@Query(new ZodValidationPipe(listScopeQuerySchema)) {scope, asOf}: ListScopeQuery,
	): Promise<MerchantGroupsResponse | ScopedMerchantGroupsResponse> {
		if (scope && asOf) return this.merchantSpendingService.listScoped(account, query, scope, asOf);
		return this.merchantSpendingService.list(account, query);
	}

	// NestJS: routes match in declaration order.
	@Get('ranking')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getRanking(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableMerchantRankingQuerySchema))
		query: PeriodScopable<MerchantRankingQuery, keyof ReportPeriodQuery>,
	): Promise<ScopedMerchantRanking> {
		return this.merchantSpendingService.getRanking(account, query);
	}

	@Get(':id')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	get(@CurrentAccount() account: Account, @Param('id', MerchantGroupIdPipe) id: string): Promise<MerchantGroup> {
		return this.merchantSpendingService.get(account, id);
	}

	@Get(':id/periods')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getPeriods(
		@CurrentAccount() account: Account,
		@Param('id', MerchantGroupIdPipe) id: string,
		@Query(new ZodValidationPipe(scopableCashFlowQuerySchema))
		query: PeriodScopable<MerchantGroupPeriodsQuery, 'from' | 'to'>,
	): Promise<ScopedMerchantGroupPeriods> {
		return this.merchantSpendingService.getPeriods(account, id, query);
	}
}
