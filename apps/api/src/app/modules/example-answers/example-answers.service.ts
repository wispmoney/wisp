import {InjectQueue} from '@nestjs/bullmq';
import {Inject, Injectable, Logger, OnApplicationBootstrap} from '@nestjs/common';
import {HttpAdapterHost} from '@nestjs/core';
import {InjectRepository} from '@nestjs/typeorm';
import {type ExampleAnswers, exampleReads, listedDaysOf} from '@wisp/contracts';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {type RequestListener, createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
import {Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {Account} from '@modules/account/account.entity';
import {newDemo} from '@modules/account/demo-account';
import {ExampleAccountService} from '@modules/example-account/example-account.service';

import {UnansweredReadError} from './errors/unanswered-read.error';
import {
	EXAMPLE_ANSWERS_QUEUE,
	EXAMPLE_ANSWERS_SCHEDULER_ID,
	PREPARE_EXAMPLE_ANSWERS_JOB,
} from './example-answers-queue.constants';

const STORED = 'example-answers';
const LOCK = 'example-answers:preparing';
const CHECK_EVERY_MS = 5 * 60 * 1000;
const PREPARATION_TIMEOUT_MS = 60_000;
const LOGO_PATHS = /\/merchant-logos\/[\w/-]+/g;
const RELEASE_LOCK = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

const compress = promisify(gzip);

@Injectable()
export class ExampleAnswersService implements OnApplicationBootstrap {
	private readonly logger = new Logger(ExampleAnswersService.name);

	constructor(
		@InjectRepository(Account) private readonly accounts: Repository<Account>,
		@InjectQueue(EXAMPLE_ANSWERS_QUEUE) private readonly queue: Queue,
		@Inject(REDIS) private readonly redis: Redis,
		private readonly http: HttpAdapterHost,
		private readonly sessions: SessionService,
		private readonly exampleAccount: ExampleAccountService,
		private readonly accountDeletion: AccountDeletionService,
		private readonly config: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: EXAMPLE_ANSWERS_SCHEDULER_ID,
				jobName: PREPARE_EXAMPLE_ANSWERS_JOB,
				everyMs: CHECK_EVERY_MS,
			},
			{enabled: true, configurationService: this.config, logger: this.logger},
		);
	}

	latest(): Promise<Buffer | null> {
		return this.redis.hgetBuffer(STORED, 'answers');
	}

	async prepareIfDue(): Promise<void> {
		if (!(await this.isDue())) return;
		const holder = randomUUID();
		if (!(await this.redis.set(LOCK, holder, 'PX', 2 * PREPARATION_TIMEOUT_MS, 'NX'))) return;
		try {
			if (await this.isDue()) await this.prepare(dateInAppTimeZone(this.clock.now()));
		} finally {
			await this.redis.eval(RELEASE_LOCK, 1, LOCK, holder);
		}
	}

	private async isDue(): Promise<boolean> {
		const [day, revision] = await this.redis.hmget(STORED, 'day', 'revision');
		return day !== dateInAppTimeZone(this.clock.now()) || revision !== this.revision();
	}

	private revision(): string {
		return this.config.get('IMAGE_REVISION') ?? '';
	}

	private async prepare(day: string): Promise<void> {
		const demo = await this.accounts.save(this.accounts.create(newDemo(this.clock.now(), APP_TIME_ZONE)));
		let answers: ExampleAnswers;
		try {
			await this.exampleAccount.load(demo.id, day);
			answers = await this.read(demo.id, day);
		} finally {
			await this.accountDeletion.remove(demo, {farewell: false});
		}
		await this.redis.hset(STORED, {
			day,
			revision: this.revision(),
			answers: await compress(JSON.stringify(answers), {level: 9}),
		});
	}

	// apps/api/docs/demo-accounts.md, "The public site's answers": the reads go through the API's own routes, as a browser's do.
	private async read(demoId: Account['id'], day: string): Promise<ExampleAnswers> {
		const cookie = await this.sessions.openFor(demoId, PREPARATION_TIMEOUT_MS / 1000);
		const server = createServer(this.http.httpAdapter.getInstance<RequestListener>());
		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		const signal = AbortSignal.timeout(PREPARATION_TIMEOUT_MS);
		const get = async (path: string) => {
			const response = await fetch(origin + path, {headers: {cookie}, signal});
			if (!response.ok) throw new UnansweredReadError(path, response.status);
			return response;
		};
		try {
			const reads: ExampleAnswers['reads'] = {};
			const answer = async (paths: string[]) => {
				for (const path of paths) reads[path] ??= await (await get(path)).json();
			};
			await answer(exampleReads(day, null));
			await answer(exampleReads(day, listedDaysOf(reads)));
			const logos: ExampleAnswers['logos'] = {};
			for (const path of new Set(JSON.stringify(reads).match(LOGO_PATHS))) {
				const picture = Buffer.from(await (await get(path)).arrayBuffer());
				logos[path] = `data:image/png;base64,${picture.toString('base64')}`;
			}
			return {day, reads, logos};
		} finally {
			server.closeAllConnections();
			server.close();
		}
	}
}
