import {INestApplication, ValidationPipe} from '@nestjs/common';
import {NestExpressApplication} from '@nestjs/platform-express';
import {Test} from '@nestjs/testing';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import webPush from 'web-push';

import {ConfigurationService} from '@core/config/config.service';
import {mcpOriginMiddleware} from '@core/personal-access-token/mcp-origin.middleware';

import {ErrorTrackingReceiver, startErrorTrackingReceiver} from '../utils/error-tracking-receiver';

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
let operatorAlertsEnabled = false;
let emailSenderConfigured = false;
let productionSignUpLimits = false;
let errorTrackingEnabled = false;
let errorTrackingReceiver: ErrorTrackingReceiver | undefined;
let aiAllowances: AiAllowancesE2e | undefined;
let aiFreePool: AiFreePoolE2e | undefined;
let braveSearches: BraveSearchesE2e | undefined;

type AiAllowancesE2e = Record<'free' | 'subscriber', {max: number; dailyRefill: number}>;
type AiFreePoolE2e = {usd: number; historyStopUsd: number; newestRows: number};
type BraveSearchesE2e = Record<'free' | 'subscriber', number>;

/** The web app's error tracking address the API hands out when error tracking is on; nothing is sent to it. */
export const WEB_ERROR_TRACKING_E2E_DSN = 'https://e2e0web0key@errors.example.test/2';
/** The image revision error tracking tags events with. */
export const IMAGE_REVISION_E2E = '0123456789abcdef0123456789abcdef01234567';

export function enableAiCategorizationE2e(): void {
	aiCategorizationEnabled = true;
}

/** Categorizes with a model that has a list price, so usage records carry a cost; others use `test-model`. */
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

/** File import with its column mapper; specs replace `LayoutMapper.mapLayout`, so no model is called. */
export function enableFileImportMapperE2e(): void {
	fileImportEnabled = true;
	fileImportMapperEnabled = true;
}

/** New accounts get no bank sync and import files, as in production; test stacks otherwise give it to them. */
export function startNewAccountsFileFirstE2e(): void {
	bankSyncDefault = false;
	fileImportEnabled = true;
}

/** Gives the app an operator address, so operator alerts reach Mailpit. */
export function enableOperatorAlertsE2e(): void {
	operatorAlertsEnabled = true;
}

/** Gives the app a configured sender and Reply-To address, as production has; without it the code default sender is used. */
export function configureEmailSenderE2e(): void {
	emailSenderConfigured = true;
}

/** Keeps production's per-address sign-up limits; other specs sign up many times from the one test address. */
export function limitSignUpsPerIpE2e(): void {
	productionSignUpLimits = true;
}

/** Gives the app throwaway VAPID keys; specs replace `WebPushSender.send`, so no push service is contacted. */
export function enableWebPushE2e(): void {
	webPushEnabled = true;
}

/** Sends the API's errors to a local receiver, read with `receivedErrors()`, and gives the web app an address. */
export function enableErrorTrackingE2e(): void {
	errorTrackingEnabled = true;
}

/** Small AI allowances, so a spec can import past them; others keep the production sizes. */
export function limitAiAllowancesE2e(allowances: AiAllowancesE2e): void {
	aiAllowances = allowances;
}

/** A small free pool, so a spec can use it up with seeded usage records; others keep the production sizes. */
export function limitAiFreePoolE2e(pool: AiFreePoolE2e): void {
	aiFreePool = pool;
}

/** Small monthly search budgets, so a spec can search past them; others keep the production budgets. */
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

	if (productionSignUpLimits) {
		delete process.env.SIGN_UP_LIMIT_PER_IP_HOUR;
		delete process.env.SIGN_UP_LIMIT_PER_IP_DAY;
	} else {
		process.env.SIGN_UP_LIMIT_PER_IP_HOUR = '100000';
		process.env.SIGN_UP_LIMIT_PER_IP_DAY = '100000';
	}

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

	// Merchant logos and the column mapper call the same model API, so they need a key; their specs replace the call.
	if (aiCategorizationEnabled || merchantLogosEnabled || fileImportMapperEnabled) {
		process.env.AI_CATEGORIZATION_MODEL = aiCategorizationModel;
		process.env.ANTHROPIC_API_KEY = 'test-only-placeholder';
	} else {
		delete process.env.ANTHROPIC_API_KEY;
	}
	// Specs that search replace `BraveWebSearchClient.prototype.search`, so no search API is called.
	if (aiCategorizationWebSearchEnabled) process.env.BRAVE_SEARCH_API_KEY = 'test-only-placeholder';
	else delete process.env.BRAVE_SEARCH_API_KEY;

	const [{seedAccounts}, {AppModule}] = await Promise.all([
		import('../../scripts/seed-data/seed-accounts'),
		import('../../src/app.module'),
	]);
	const moduleFixture = await Test.createTestingModule({imports: [AppModule]}).compile();
	app = moduleFixture.createNestApplication({forceCloseConnections: true, bodyParser: false});
	(app as NestExpressApplication).useBodyParser('json');
	(app as NestExpressApplication).set('query parser', 'extended');
	const webOrigin = new URL(app.get(ConfigurationService).get('WEB_BASE_URL')).origin;
	app.use(mcpOriginMiddleware(webOrigin));
	app.enableCors({origin: webOrigin, credentials: true});
	app.useGlobalPipes(new ValidationPipe({whitelist: true, transform: true}));
	await app.init();

	await seedAccounts(app);
	// Starting the app and syncing the schema on a cold CI runner can take longer than Jest's 5 s default.
}, 60_000);

afterAll(async () => {
	if (app) await app.close();
	await errorTrackingReceiver?.close();
});

export function getApp() {
	return app;
}

/** The web app's origin, which the API requires on every signed-in change. */
export function webOrigin(): string {
	return new URL(app.get(ConfigurationService).get('WEB_BASE_URL')).origin;
}

/** A signed-in agent that sends the web app's Origin, as the browser does; `.unset('Origin')` on a request drops it. */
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
