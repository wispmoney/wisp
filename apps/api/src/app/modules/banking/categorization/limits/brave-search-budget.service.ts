import {Injectable} from '@nestjs/common';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';

import {AiPlan, aiPlanOf} from './ai-allowance';

/**
 * The month's merchant-lookup budget per plan (`docs/ai-limits.md`, "Merchant lookups"): all free accounts share one
 * count, all subscribers another.
 */
@Injectable()
export class BraveSearchBudget {
	constructor(
		private readonly dataSource: DataSource,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	/**
	 * Counts one search for the account's plan, or refuses it once this month's budget is used. The check and the count
	 * are one statement, so concurrent workers never take the same last search.
	 */
	async take(accountId: string): Promise<boolean> {
		const owner = await this.dataSource
			.getRepository(Account)
			.findOne({select: {id: true, bankSyncEnabled: true}, where: {id: accountId}});
		if (!owner) return false;
		const plan = aiPlanOf(owner);
		const taken = await this.dataSource.query<{count: number}[]>(
			`INSERT INTO brave_search_months (month, plan, count) SELECT $1, $2, 1 WHERE $3 > 0
			ON CONFLICT (month, plan) DO UPDATE SET count = brave_search_months.count + 1
			WHERE brave_search_months.count < $3
			RETURNING count`,
			[dateInAppTimeZone(this.clock.now()).slice(0, 7), plan, this.budgetOf(plan)],
		);
		return taken.length > 0;
	}

	private budgetOf(plan: AiPlan): number {
		return this.configurationService.get(
			plan === 'SUBSCRIBER' ? 'BRAVE_SEARCH_SUBSCRIBER_MONTHLY_BUDGET' : 'BRAVE_SEARCH_FREE_MONTHLY_BUDGET',
		);
	}
}
