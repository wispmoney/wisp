import {z} from 'zod';

import categorizationContract from '@modules/banking/categorization/providers/claude-categorization-contract.json';

const portSchema = z.coerce.number().int().min(0).max(65535);

const durationPattern = /^[0-9]+(s|m|h|d|w)$/;
const durationSchema = z.string().regex(durationPattern);
const strictBooleanEnvSchema = z.preprocess((value) => {
	if (typeof value !== 'string') return value;
	const normalized = value.trim().toLowerCase();
	if (normalized === 'true') return true;
	if (normalized === 'false') return false;
	return value;
}, z.boolean());

const emptyAsUnset = <T extends z.ZodType>(schema: T) =>
	z.preprocess((value) => (value === '' ? undefined : value), schema);

export const ENV_VALUES = ['development', 'production', 'test'] as const;
export type NodeEnv = (typeof ENV_VALUES)[number];

export const configSchema = z
	.object({
		WEB_BASE_URL: z.string().url(),
		NODE_ENV: z.enum(ENV_VALUES),
		PORT: portSchema,
		API_URL: z.string().min(1),

		DB_HOST: z.string().min(1),
		DB_PORT: portSchema,
		DB_USERNAME: z.string().min(1),
		DB_PASSWORD: z.string().min(1),
		DB_NAME: z.string().min(1),
		DB_SYNCHRONIZE: strictBooleanEnvSchema,

		SESSION_SECRET: z.string().min(32),
		SESSION_EXPIRATION: durationSchema,
		SESSION_REDIS_KEY: z.string().min(1),
		SESSION_COOKIE_NAME: z.string().min(1).default('session'),
		SESSION_COOKIE_PATH: z
			.string()
			.regex(/^\/[^\s]*$/)
			.default('/'),

		REDIS_URL: z.string().url(),

		AI_CATEGORIZATION_ENABLED: strictBooleanEnvSchema.default(false),
		AI_CATEGORIZATION_MODEL: z.string().min(1).max(128).default('claude-haiku-5-5'),
		AI_CATEGORIZATION_EFFORT: z.enum(categorizationContract.efforts).default('xhigh'),
		AI_CATEGORIZATION_WEB_SEARCH_ENABLED: strictBooleanEnvSchema.default(false),
		ANTHROPIC_API_KEY: z.string().min(1).optional(),
		/** The model-call credit, in USD, the stats page measures a month's AI spend against. */
		AI_CREDIT_USD: z.coerce.number().positive().default(100),
		BRAVE_SEARCH_API_KEY: z.string().min(1).optional(),
		/**
		 * Each account's AI allowance in categorized rows: its size when full and the rows it gets back each day (50 a
		 * day is about 1,500 a month). Accounts with bank sync are subscribers (`ai-allowance.ts`).
		 */
		AI_ALLOWANCE_FREE_MAX: z.coerce.number().int().positive().default(10_000),
		AI_ALLOWANCE_FREE_DAILY_REFILL: z.coerce.number().int().positive().default(50),
		AI_ALLOWANCE_SUBSCRIBER_MAX: z.coerce.number().int().positive().default(20_000),
		AI_ALLOWANCE_SUBSCRIBER_DAILY_REFILL: z.coerce.number().int().positive().default(100),
		/**
		 * What free accounts together may spend on model calls each credit period, in USD of recorded cost. All their
		 * rows stop at the pool; rows past each account's newest (older history) stop at the history stop.
		 */
		AI_FREE_POOL_USD: z.coerce.number().positive().default(80),
		AI_FREE_POOL_HISTORY_STOP_USD: z.coerce.number().positive().default(72),
		AI_FREE_POOL_NEWEST_ROWS: z.coerce.number().int().positive().default(150),
		/**
		 * Merchant lookups a calendar month may send to the search API, shared by all free accounts (Brave's free
		 * credit) and by all subscribers (paid searches).
		 */
		BRAVE_SEARCH_FREE_MONTHLY_BUDGET: z.coerce.number().int().nonnegative().default(1_000),
		BRAVE_SEARCH_SUBSCRIBER_MONTHLY_BUDGET: z.coerce.number().int().nonnegative().default(4_000),

		MERCHANT_LOGOS_ENABLED: strictBooleanEnvSchema.default(false),
		// The call that names the business behind a merchant; it uses ANTHROPIC_API_KEY.
		MERCHANT_IDENTIFICATION_MODEL: z.string().min(1).max(128).default('claude-sonnet-5-5'),
		MERCHANT_IDENTIFICATION_EFFORT: z.enum(categorizationContract.efforts).default('high'),
		MERCHANT_LOGOS_CACHED_ONLY: strictBooleanEnvSchema.default(false),
		/** logo.dev's secret key; without it logos come from the merchants' own sites only. */
		LOGO_DEV_SECRET_KEY: z.string().min(1).optional(),

		/** Whether this server talks to Enable Banking at all; each account also needs its own bank-sync capability. */
		BANKING_INTEGRATION_ENABLED: strictBooleanEnvSchema.default(true),
		/** The bank-sync capability a new account gets; without it the account imports files only. */
		BANK_SYNC_DEFAULT: strictBooleanEnvSchema.default(false),
		// Statement file upload (`/bank-imports`); every import route answers 404 while it is off.
		FILE_IMPORT_ENABLED: strictBooleanEnvSchema.default(false),
		// Working out an unknown table's columns with one Anthropic API call per file; needs ANTHROPIC_API_KEY.
		FILE_IMPORT_MAPPER_ENABLED: strictBooleanEnvSchema.default(false),
		FILE_IMPORT_MAPPER_MODEL: z.string().min(1).max(128).default('claude-sonnet-5-5'),
		// Enable Banking credentials: all required while BANKING_INTEGRATION_ENABLED, none needed without it.
		ENABLE_BANKING_API_URL: z.string().url().optional(),
		ENABLE_BANKING_APPLICATION_ID: z.string().min(1).optional(),
		ENABLE_BANKING_PRIVATE_KEY_B64: z.string().min(1).optional(),
		ENABLE_BANKING_PRIVATE_KEY_PATH: z.string().min(1).optional(),
		ENABLE_BANKING_REDIRECT_URL: z.string().url().optional(),
		/** AES-256-GCM key for stored provider sessions: base64 of exactly 32 bytes. */
		BANKING_SESSION_ENCRYPTION_KEY_B64: z
			.string()
			.refine((value) => Buffer.from(value, 'base64').length === 32, 'Must be base64 of exactly 32 bytes.'),
		/** AES-256-GCM key for stored two-factor authentication secrets: base64 of exactly 32 bytes. */
		TWO_FACTOR_ENCRYPTION_KEY_B64: z
			.string()
			.refine((value) => Buffer.from(value, 'base64').length === 32, 'Must be base64 of exactly 32 bytes.'),

		BANKING_SYNC_INTERVAL: durationSchema.default('6h'),
		BANKING_SYNC_DISPATCH_INTERVAL: durationSchema.default('10m'),
		BANKING_SYNC_RUNNING_TIMEOUT: durationSchema.default('30m'),
		BANK_CONNECTION_ALERTS_ENABLED: strictBooleanEnvSchema.default(true),

		/**
		 * VAPID key pair (base64url) and contact (`mailto:` or `https:`); without them no push is sent. Empty counts as
		 * unset, so a Compose file can pass them through when they are not configured.
		 */
		WEB_PUSH_VAPID_PUBLIC_KEY: emptyAsUnset(z.string().min(1).optional()),
		WEB_PUSH_VAPID_PRIVATE_KEY: emptyAsUnset(z.string().min(1).optional()),
		WEB_PUSH_VAPID_SUBJECT: emptyAsUnset(
			z
				.string()
				.regex(/^(mailto:|https:\/\/)\S+$/)
				.optional(),
		),

		EMAIL_HOST: z.string().min(1),
		EMAIL_PORT: portSchema,
		EMAIL_SECURE: strictBooleanEnvSchema.default(false),
		EMAIL_USERNAME: z.string().min(1).optional(),
		EMAIL_PASSWORD: z.string().min(1).optional(),
		EMAIL_REQUIRE_TLS: strictBooleanEnvSchema.default(false),
		EMAIL_FROM: z.string().trim().min(1).optional(),
		/** The Reply-To address on every email; unset or empty sends no Reply-To header. */
		EMAIL_REPLY_TO: emptyAsUnset(z.string().trim().email().optional()),
		/** Where operator alerts go, such as a scheduled bank sync run that fails as a whole; unset or empty sends none. */
		OPERATOR_ALERT_EMAIL: emptyAsUnset(z.string().trim().email().optional()),
		/** The wait before a deleted account's failed bank disconnect is tried again, doubled after each try. */
		BANK_DISCONNECT_RETRY_DELAY_MS: z.coerce.number().int().positive().default(60_000),
		EMAIL_VERIFICATION_EXPIRATION: durationSchema,
		EMAIL_VERIFICATION_REDIS_KEY: z.string().min(1),

		PASSWORD_RESET_EXPIRATION: durationSchema,
		PASSWORD_RESET_REDIS_KEY: z.string().min(1),

		/**
		 * Where the API sends its unexpected errors (a Sentry-protocol DSN, Bugsink in production) and the address it
		 * hands the web app for the same. Unset or empty sends nothing.
		 */
		BUGSINK_DSN: emptyAsUnset(z.string().url().optional()),
		BUGSINK_WEB_DSN: emptyAsUnset(z.string().url().optional()),
		/** The commit the running image was built from; error events carry it as their release. */
		IMAGE_REVISION: emptyAsUnset(z.string().trim().min(1).max(64).optional()),

		THROTTLE_TTL: durationSchema,
		THROTTLE_LIMIT: z.coerce.number().int().positive(),
		/** Sign-ups one client address may make in an hour and in a day; test stacks raise them, as every request comes from one address. */
		SIGN_UP_LIMIT_PER_IP_HOUR: z.coerce.number().int().positive().default(5),
		SIGN_UP_LIMIT_PER_IP_DAY: z.coerce.number().int().positive().default(20),
	})
	.superRefine((config, context) => {
		// Production schema changes go through migrations only.
		if (config.NODE_ENV === 'production' && config.DB_SYNCHRONIZE) {
			context.addIssue({
				code: 'custom',
				path: ['DB_SYNCHRONIZE'],
				message: 'DB_SYNCHRONIZE must be false in production.',
			});
		}

		const hasEmailUsername = config.EMAIL_USERNAME !== undefined;
		const hasEmailPassword = config.EMAIL_PASSWORD !== undefined;

		if (hasEmailUsername !== hasEmailPassword) {
			context.addIssue({
				code: 'custom',
				path: ['EMAIL_USERNAME'],
				message: 'Configure both EMAIL_USERNAME and EMAIL_PASSWORD for SMTP authentication.',
			});
		}

		if (config.EMAIL_HOST === 'smtp.gmail.com') {
			if (!hasEmailUsername || !hasEmailPassword) {
				context.addIssue({
					code: 'custom',
					path: ['EMAIL_USERNAME'],
					message: 'Gmail SMTP requires EMAIL_USERNAME and EMAIL_PASSWORD.',
				});
			}

			if (config.EMAIL_PORT !== 587 || config.EMAIL_SECURE || !config.EMAIL_REQUIRE_TLS) {
				context.addIssue({
					code: 'custom',
					path: ['EMAIL_REQUIRE_TLS'],
					message: 'Gmail SMTP must use port 587 with STARTTLS required.',
				});
			}

			if (!config.EMAIL_FROM) {
				context.addIssue({
					code: 'custom',
					path: ['EMAIL_FROM'],
					message: 'Gmail SMTP requires a configured sender address.',
				});
			}
		}

		const webPushKeys = [
			config.WEB_PUSH_VAPID_PUBLIC_KEY,
			config.WEB_PUSH_VAPID_PRIVATE_KEY,
			config.WEB_PUSH_VAPID_SUBJECT,
		].filter((value) => value !== undefined);
		if (webPushKeys.length !== 0 && webPushKeys.length !== 3) {
			context.addIssue({
				code: 'custom',
				path: ['WEB_PUSH_VAPID_PUBLIC_KEY'],
				message:
					'Configure all of WEB_PUSH_VAPID_PUBLIC_KEY, WEB_PUSH_VAPID_PRIVATE_KEY and WEB_PUSH_VAPID_SUBJECT, or none.',
			});
		}

		const hasPrivateKeyB64 = config.ENABLE_BANKING_PRIVATE_KEY_B64 !== undefined;
		const hasPrivateKeyPath = config.ENABLE_BANKING_PRIVATE_KEY_PATH !== undefined;

		if (config.BANKING_INTEGRATION_ENABLED && hasPrivateKeyB64 === hasPrivateKeyPath) {
			context.addIssue({
				code: 'custom',
				path: ['ENABLE_BANKING_PRIVATE_KEY_B64'],
				message: 'Configure exactly one of ENABLE_BANKING_PRIVATE_KEY_B64 or ENABLE_BANKING_PRIVATE_KEY_PATH.',
			});
		}

		if (config.BANKING_INTEGRATION_ENABLED) {
			for (const key of [
				'ENABLE_BANKING_API_URL',
				'ENABLE_BANKING_APPLICATION_ID',
				'ENABLE_BANKING_REDIRECT_URL',
			] as const) {
				if (config[key] === undefined) {
					context.addIssue({
						code: 'custom',
						path: [key],
						message: `Configure ${key} when banking integration is enabled.`,
					});
				}
			}
		}

		if (config.BANK_SYNC_DEFAULT && !config.BANKING_INTEGRATION_ENABLED) {
			context.addIssue({
				code: 'custom',
				path: ['BANK_SYNC_DEFAULT'],
				message: 'BANK_SYNC_DEFAULT needs banking integration and its Enable Banking credentials.',
			});
		}

		if (!config.BANK_SYNC_DEFAULT && !config.FILE_IMPORT_ENABLED) {
			context.addIssue({
				code: 'custom',
				path: ['FILE_IMPORT_ENABLED'],
				message: 'Turn on FILE_IMPORT_ENABLED or BANK_SYNC_DEFAULT, or new accounts can add no data.',
			});
		}

		if (!config.BANKING_INTEGRATION_ENABLED && (hasPrivateKeyB64 || hasPrivateKeyPath)) {
			context.addIssue({
				code: 'custom',
				path: ['BANKING_INTEGRATION_ENABLED'],
				message: 'Do not configure an Enable Banking private key when banking integration is disabled.',
			});
		}

		if (config.AI_CATEGORIZATION_ENABLED && !config.ANTHROPIC_API_KEY) {
			context.addIssue({
				code: 'custom',
				path: ['ANTHROPIC_API_KEY'],
				message: 'Configure ANTHROPIC_API_KEY when Claude categorization is enabled.',
			});
		}

		if (
			config.AI_CATEGORIZATION_ENABLED &&
			config.AI_CATEGORIZATION_WEB_SEARCH_ENABLED &&
			!config.BRAVE_SEARCH_API_KEY
		) {
			context.addIssue({
				code: 'custom',
				path: ['BRAVE_SEARCH_API_KEY'],
				message: 'Configure BRAVE_SEARCH_API_KEY when categorization web search is enabled.',
			});
		}

		if (config.FILE_IMPORT_MAPPER_ENABLED && !config.ANTHROPIC_API_KEY) {
			context.addIssue({
				code: 'custom',
				path: ['ANTHROPIC_API_KEY'],
				message: 'Configure ANTHROPIC_API_KEY when the file import column mapper is enabled.',
			});
		}

		if (config.MERCHANT_LOGOS_ENABLED && !config.MERCHANT_LOGOS_CACHED_ONLY && !config.ANTHROPIC_API_KEY) {
			context.addIssue({
				code: 'custom',
				path: ['ANTHROPIC_API_KEY'],
				message: 'Configure ANTHROPIC_API_KEY when merchant logos are enabled.',
			});
		}
	});

export type Config = z.infer<typeof configSchema>;
