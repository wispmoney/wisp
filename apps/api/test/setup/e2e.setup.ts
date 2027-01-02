import {INestApplication} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {DiscoveryModule, DiscoveryService} from '@nestjs/core';
import {NestExpressApplication} from '@nestjs/platform-express';
import {Test} from '@nestjs/testing';
import {getOptionsToken} from '@nestjs/throttler';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import webPush from 'web-push';

import type {Config} from '@core/config/config.schema';
import {ConfigurationService} from '@core/config/config.service';
import {corsOrigins} from '@core/cors/cors-origins';
import {mcpOriginMiddleware} from '@core/personal-access-token/mcp-origin.middleware';
import {LIMITS_ENABLED, throttlerOptions} from '@core/rate-limit/rate-limit.module';
import {REDIS} from '@core/redis/redis.constants';
import {readLongAddresses} from '@core/validation/long-addresses';

import {ErrorTrackingReceiver, startErrorTrackingReceiver} from '../utils/error-tracking-receiver';
import {waitFor} from '../utils/wait-utils';

export const OPERATOR_ALERT_E2E_EMAIL = 'operator@example.test';
export const EMAIL_FROM_E2E = {name: 'Wisp', address: 'no-reply@example.test'};
export const EMAIL_REPLY_TO_E2E = 'support@example.test';

let app: INestApplication<Server>;
let aiCategorizationEnabled = false;
let aiCategorizationWebSearchEnabled = false;
let aiCategorizationModel = 'test-model';
let merchantLogosEnabled = false;
let webPushEnabled = false;
let fileImportEnabled = false;
let fileImportMapperEnabled = false;
let bankSyncDefault = true;
let bankingIntegrationOff = false;
let operatorAlertsEnabled = false;
let emailSenderConfigured = false;
let requestLimits = false;
let errorTrackingEnabled = false;
let queuedJobsEnabled = false;
let errorTrackingReceiver: ErrorTrackingReceiver | undefined;
let aiAllowances: AiAllowancesE2e | undefined;
let aiFreePool: AiFreePoolE2e | undefined;
let braveSearches: BraveSearchesE2e | undefined;

type AiAllowancesE2e = Record<'free' | 'subscriber', {max: number; dailyRefill: number}>;
type AiFreePoolE2e = {usd: number; historyStopUsd: number; newestRows: number};
type BraveSearchesE2e = Record<'free' | 'subscriber', number>;

export const WEB_ERROR_TRACKING_E2E_DSN = 'https://e2e0web0key@errors.example.test/2';
export const IMAGE_REVISION_E2E = '0123456789abcdef0123456789abcdef01234567';

export function enableAiCategorizationE2e(): void {
	aiCategorizationEnabled = true;
}

export function useAiCategorizationModelE2e(model: string): void {
	aiCategorizationModel = model;
}

export function enableAiCategorizationWebSearchE2e(): void {
	aiCategorizationWebSearchEnabled = true;
}

export function enableMerchantLogosE2e(): void {
	merchantLogosEnabled = true;
}

export function enableFileImportE2e(): void {
	fileImportEnabled = true;
}

export function enableFileImportMapperE2e(): void {
	fileImportEnabled = true;
	fileImportMapperEnabled = true;
}

export function startNewAccountsFileFirstE2e(): void {
	bankSyncDefault = false;
	fileImportEnabled = true;
}

export function turnBankingIntegrationOffE2e(): void {
	startNewAccountsFileFirstE2e();
	bankingIntegrationOff = true;
}

export function enableOperatorAlertsE2e(): void {
	operatorAlertsEnabled = true;
}

export function configureEmailSenderE2e(): void {
	emailSenderConfigured = true;
}

export async function withRequestLimitsE2e(run: () => Promise<void>): Promise<void> {
	await endRequestWindowsE2e();
	requestLimits = true;
	try {
		await run();
	} finally {
		requestLimits = false;
	}
}

export async function endRequestWindowsE2e(...windows: string[]): Promise<void> {
	const redis = app.get(REDIS);
	const patterns = windows.length
		? windows.map((window) => `{*:${window}}:*`)
		: ['{*}:hits', '{*}:blocked', '{*}:taken'];
	const keys = (await Promise.all(patterns.map((pattern) => redis.keys(pattern)))).flat();
	if (keys.length > 0) await redis.del(...keys);
}

export function enableWebPushE2e(): void {
	webPushEnabled = true;
}

export function enableErrorTrackingE2e(): void {
	errorTrackingEnabled = true;
}

export function enableQueuedJobsE2e(): void {
	queuedJobsEnabled = true;
}

export function limitAiAllowancesE2e(allowances: AiAllowancesE2e): void {
	aiAllowances = allowances;
}

export function limitAiFreePoolE2e(pool: AiFreePoolE2e): void {
	aiFreePool = pool;
}

export function limitBraveSearchesE2e(budgets: BraveSearchesE2e): void {
	braveSearches = budgets;
}

export function receivedErrors(): ErrorTrackingReceiver {
	if (!errorTrackingReceiver) throw new Error('Call enableErrorTrackingE2e() in the spec first.');
	return errorTrackingReceiver;
}

beforeAll(async () => {
	process.env.NODE_ENV = 'test';
	process.env.AI_CATEGORIZATION_ENABLED = String(aiCategorizationEnabled);
	process.env.AI_CATEGORIZATION_WEB_SEARCH_ENABLED = String(aiCategorizationWebSearchEnabled);
	process.env.MERCHANT_LOGOS_ENABLED = String(merchantLogosEnabled);
	process.env.FILE_IMPORT_ENABLED = String(fileImportEnabled);
	process.env.FILE_IMPORT_MAPPER_ENABLED = String(fileImportMapperEnabled);
	process.env.BANK_SYNC_DEFAULT = String(bankSyncDefault);

	const aiLimitEnv = {
		AI_ALLOWANCE_FREE_MAX: aiAllowances?.free.max,
		AI_ALLOWANCE_FREE_DAILY_REFILL: aiAllowances?.free.dailyRefill,
		AI_ALLOWANCE_SUBSCRIBER_MAX: aiAllowances?.subscriber.max,
		AI_ALLOWANCE_SUBSCRIBER_DAILY_REFILL: aiAllowances?.subscriber.dailyRefill,
		AI_FREE_POOL_USD: aiFreePool?.usd,
		AI_FREE_POOL_HISTORY_STOP_USD: aiFreePool?.historyStopUsd,
		AI_FREE_POOL_NEWEST_ROWS: aiFreePool?.newestRows,
		BRAVE_SEARCH_FREE_MONTHLY_BUDGET: braveSearches?.free,
		BRAVE_SEARCH_SUBSCRIBER_MONTHLY_BUDGET: braveSearches?.subscriber,
	};
	for (const [name, value] of Object.entries(aiLimitEnv)) {
		if (value === undefined) delete process.env[name];
		else process.env[name] = String(value);
	}

	if (operatorAlertsEnabled) process.env.OPERATOR_ALERT_EMAIL = OPERATOR_ALERT_E2E_EMAIL;
	else delete process.env.OPERATOR_ALERT_EMAIL;

	if (emailSenderConfigured) {
		process.env.EMAIL_FROM = `"${EMAIL_FROM_E2E.name}" <${EMAIL_FROM_E2E.address}>`;
		process.env.EMAIL_REPLY_TO = EMAIL_REPLY_TO_E2E;
	} else {
		delete process.env.EMAIL_FROM;
		delete process.env.EMAIL_REPLY_TO;
	}

	if (webPushEnabled) {
		const {publicKey, privateKey} = webPush.generateVAPIDKeys();
		process.env.WEB_PUSH_VAPID_PUBLIC_KEY = publicKey;
		process.env.WEB_PUSH_VAPID_PRIVATE_KEY = privateKey;
		process.env.WEB_PUSH_VAPID_SUBJECT = 'mailto:push@example.test';
	} else {
		delete process.env.WEB_PUSH_VAPID_PUBLIC_KEY;
		delete process.env.WEB_PUSH_VAPID_PRIVATE_KEY;
		delete process.env.WEB_PUSH_VAPID_SUBJECT;
	}

	if (errorTrackingEnabled) {
		errorTrackingReceiver = await startErrorTrackingReceiver();
		process.env.BUGSINK_DSN = errorTrackingReceiver.dsn;
		process.env.BUGSINK_WEB_DSN = WEB_ERROR_TRACKING_E2E_DSN;
		process.env.IMAGE_REVISION = IMAGE_REVISION_E2E;
	} else {
		delete process.env.BUGSINK_DSN;
		delete process.env.BUGSINK_WEB_DSN;
		delete process.env.IMAGE_REVISION;
	}

	if (aiCategorizationEnabled || merchantLogosEnabled || fileImportMapperEnabled) {
		process.env.AI_CATEGORIZATION_MODEL = aiCategorizationModel;
		process.env.ANTHROPIC_API_KEY = 'test-only-placeholder';
	} else {
		delete process.env.ANTHROPIC_API_KEY;
	}
	if (aiCategorizationWebSearchEnabled) process.env.BRAVE_SEARCH_API_KEY = 'test-only-placeholder';
	else delete process.env.BRAVE_SEARCH_API_KEY;

	await emptyRedis();
	const [{seedAccounts}, {AppModule}] = await Promise.all([
		import('../../scripts/seed-data/seed-accounts'),
		import('../../src/app.module'),
	]);
	const testingModule = Test.createTestingModule({imports: [AppModule, DiscoveryModule]})
		.overrideProvider(getOptionsToken())
		.useFactory({
			factory: (config: ConfigurationService, redis: Redis) => ({
				...throttlerOptions(config, redis),
				skipIf: () => !requestLimits,
			}),
			inject: [ConfigurationService, REDIS],
		})
		.overrideProvider(LIMITS_ENABLED)
		.useValue(() => requestLimits);
	if (bankingIntegrationOff) {
		testingModule.overrideProvider(ConfigurationService).useFactory({
			factory: (config: ConfigService<Config, true>) => {
				config.set('BANKING_INTEGRATION_ENABLED', false);
				return new ConfigurationService(config);
			},
			inject: [ConfigService],
		});
	}
	const moduleFixture = await testingModule.compile();
	app = moduleFixture.createNestApplication({forceCloseConnections: true, bodyParser: false});
	(app as NestExpressApplication).useBodyParser('json');
	readLongAddresses(app as NestExpressApplication);
	app.use(mcpOriginMiddleware(webOrigin()));
	app.enableCors(corsOrigins(app.get(ConfigurationService)));
	await app.init();

	await clearQueues();
	await seedAccounts(app);
	if (queuedJobsEnabled) app.get(ConfigService).set('NODE_ENV', 'development');
	// Jest: a hook times out after 5 s by default.
}, 60_000);

afterEach(clearQueues, 30_000);

afterAll(async () => {
	if (app) await app.close();
	await errorTrackingReceiver?.close();
});

export async function clearQueues(): Promise<void> {
	if (!app) return;
	const queues = registeredQueues();
	const drainAndCount = async () => {
		await Promise.all(queues.map((queue) => queue.drain(true)));
		const counts = await Promise.all(queues.map((queue) => queue.getJobCountByTypes(...PENDING_JOB_STATES)));
		return counts.reduce((sum, count) => sum + count, 0);
	};
	let emptyReads = 0;
	await waitFor(
		async () => (emptyReads = (await drainAndCount()) === 0 ? emptyReads + 1 : 0),
		(reads) => reads >= EMPTY_READS_TO_SETTLE,
		20_000,
	);
}

async function emptyRedis(): Promise<void> {
	const url = process.env.REDIS_URL;
	if (!url) throw new Error('REDIS_URL is not set: run E2E tests with `npm run test:e2e`');
	const redis = new Redis(url);
	try {
		await redis.flushdb();
	} finally {
		redis.disconnect();
	}
}

export function registeredQueues(): Queue[] {
	return app
		.get(DiscoveryService)
		.getProviders()
		.map(({instance}) => instance)
		.filter((instance): instance is Queue => instance instanceof Queue);
}

const PENDING_JOB_STATES = ['active', 'waiting', 'prioritized', 'delayed'] as const;
const EMPTY_READS_TO_SETTLE = 2;

export function getApp() {
	return app;
}

export function webOrigin(): string {
	return new URL(app.get(ConfigurationService).get('WEB_BASE_URL')).origin;
}

export async function loginAgent(httpServer: Server, email: string, password: string): Promise<TestAgent> {
	const agent = request.agent(httpServer).set('Origin', webOrigin());
	await agent.post('/auth/login').send({email, password}).expect(200);
	return agent;
}

export function getSessionCookie(response: request.Response): string | undefined {
	return ([] as string[])
		.concat(response.headers['set-cookie'] || [])
		.find((cookie) => cookie.startsWith('session='));
}
