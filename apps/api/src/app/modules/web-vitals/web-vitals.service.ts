import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type OperatorWebVital,
	type OperatorWebVitals,
	WEB_VITAL_METRICS,
	type WebVitalsReport,
	routeTemplate,
} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {LessThan, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	DELETE_OLD_WEB_VITALS_JOB,
	WEB_VITALS_CLEANUP_SCHEDULER_ID,
	WEB_VITALS_QUEUE,
} from '@core/queue/queue.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {addDays} from '@modules/banking/banking.utils';

import {WebVitalSample} from './web-vital-sample.entity';

/** Days of samples the operator's speed read covers, today included; older samples are deleted once a day. */
const WINDOW_DAYS = 28;

@Injectable()
export class WebVitalsService implements OnModuleInit {
	private readonly logger = new Logger(WebVitalsService.name);

	constructor(
		@InjectRepository(WebVitalSample) private readonly samples: Repository<WebVitalSample>,
		@InjectQueue(WEB_VITALS_QUEUE) private readonly queue: Queue,
		private readonly clock: Clock,
		private readonly configurationService: ConfigurationService,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{schedulerId: WEB_VITALS_CLEANUP_SCHEDULER_ID, jobName: DELETE_OLD_WEB_VITALS_JOB, pattern: '45 3 * * *'},
			{enabled: true, configurationService: this.configurationService, logger: this.logger},
		);
	}

	async deleteOld(): Promise<void> {
		const from = addDays(dateInAppTimeZone(this.clock.now()), 1 - WINDOW_DAYS);
		await this.samples.delete({day: LessThan(from)});
	}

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
