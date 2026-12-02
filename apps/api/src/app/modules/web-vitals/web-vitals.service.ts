import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type OperatorWebVital,
	type OperatorWebVitals,
	WEB_VITAL_METRICS,
	type WebVitalsReport,
	routeTemplate,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {addDays} from '@modules/banking/banking.utils';

import {WebVitalSample} from './web-vital-sample.entity';

/** Days of samples the operator's speed read covers, today included. */
const WINDOW_DAYS = 28;

@Injectable()
export class WebVitalsService {
	constructor(
		@InjectRepository(WebVitalSample) private readonly samples: Repository<WebVitalSample>,
		private readonly clock: Clock,
	) {}

	async record(report: WebVitalsReport): Promise<void> {
		const day = dateInAppTimeZone(this.clock.now());
		const route = routeTemplate(report.route);
		await this.samples.insert(report.samples.map(({metric, value}) => ({route, metric, value, day})));
	}

	async p75ByRoute(): Promise<OperatorWebVitals> {
		const to = dateInAppTimeZone(this.clock.now());
		const from = addDays(to, 1 - WINDOW_DAYS);
		const vitals = await this.samples.query<OperatorWebVital[]>(
			`SELECT "route", "metric",
				percentile_cont(0.75) WITHIN GROUP (ORDER BY "value") AS "p75",
				count(*)::int AS "samples"
			FROM web_vital_samples
			WHERE "day" BETWEEN $1 AND $2
			GROUP BY "route", "metric"
			ORDER BY "route", array_position($3::text[], "metric")`,
			[from, to, WEB_VITAL_METRICS],
		);
		return {from, to, vitals};
	}
}
