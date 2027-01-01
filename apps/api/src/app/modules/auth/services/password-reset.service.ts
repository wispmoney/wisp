import {Inject, Injectable} from '@nestjs/common';
import type {PasswordResetErrorCode} from '@wisp/contracts';
import Redis from 'ioredis';
import ms from 'ms';
import crypto from 'node:crypto';

import {settleAll} from '@core/async/settle-all';
import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {emailOf, passwordOf} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {authError} from '@core/errors/wisp.error';
import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {
	hashSecret,
	passwordResetAccountKey,
	passwordResetTokenKey,
	revokePasswordResetToken,
} from '@modules/account/auth-secret-keys';
import {SecurityEmailService} from '@modules/account/security-email.service';

import {AfterAnswerService} from './after-answer.service';
import {EmailLimitsService} from './email-limits.service';
import {LogInTriesService} from './log-in-tries.service';

const resetError = (code: PasswordResetErrorCode) => authError(400, code);

const markOf = ({email, password}: Account) => hashSecret(`${email}:${password}`);

@Injectable()
export class PasswordResetService {
	private readonly REDIS_KEY;
	private readonly WEB_BASE_URL;
	private readonly EXPIRATION_MS: number;

	constructor(
		private readonly accountService: AccountService,
		private readonly emailService: EmailService,
		private readonly configService: ConfigurationService,
		@Inject(REDIS) private readonly redisClient: Redis,
		private readonly sessionService: SessionService,
		private readonly securityEmailService: SecurityEmailService,
		private readonly logInTries: LogInTriesService,
		private readonly emailLimits: EmailLimitsService,
		private readonly afterAnswer: AfterAnswerService,
	) {
		this.REDIS_KEY = this.configService.get('PASSWORD_RESET_REDIS_KEY');
		this.WEB_BASE_URL = this.configService.get('WEB_BASE_URL');
		this.EXPIRATION_MS = ms(this.configService.get('PASSWORD_RESET_EXPIRATION') as ms.StringValue);
	}

	async requestPasswordReset(email: string): Promise<void> {
		await this.emailLimits.takePasswordReset(email);
		this.afterAnswer.run('a password reset link', () => this.sendResetLink(email));
	}

	private async sendResetLink(email: string): Promise<void> {
		const account = await this.accountService.findByEmail(email);
		if (!account) return;

		const token = await this._createToken(account);
		const resetUrl = this._createUrl(emailOf(account), token);
		const expiration = ms(this.EXPIRATION_MS, {long: true});

		await this.emailService.send(
			{
				to: emailOf(account),
				subject: 'Reset your Wisp password',
				template: 'reset-password',
				context: {resetUrl, expiration},
			},
			account.id,
		);
	}

	async resetPassword(password: string, token: string, userAgent: string | undefined): Promise<void> {
		const tokenKey = passwordResetTokenKey(this.REDIS_KEY, hashSecret(token));
		const stored = await this.redisClient.get(tokenKey);
		const [accountId, credentialsMark] = stored?.split(':') ?? [];
		if (!accountId) throw resetError('invalid_token');

		const account = await this.accountService.findById(accountId);
		if (credentialsMark !== markOf(account)) throw resetError('invalid_token');
		if (await this.accountService.isPasswordValid(passwordOf(account), password)) {
			throw resetError('password_unchanged');
		}
		const hash = await this.accountService.hashPassword(password);

		// Redis: GETDEL lets exactly one of concurrent submissions of the same link through.
		if ((await this.redisClient.getdel(tokenKey)) !== stored) throw resetError('invalid_token');
		if (!(await this.accountService.replacePassword(account, hash))) throw resetError('invalid_token');
		await settleAll([
			this.sessionService.revokeAllCredentials(accountId, null),
			this.revokeForAccount(accountId),
			this.logInTries.clear(emailOf(account)),
			this.securityEmailService.passwordChanged(account, userAgent),
		]);
	}

	revokeForAccount(accountId: Account['id']) {
		return revokePasswordResetToken(this.redisClient, this.REDIS_KEY, accountId);
	}

	private async _createToken(account: Account) {
		const token: string = crypto.randomUUID();
		const tokenHash = hashSecret(token);
		const expirationSeconds = Math.floor(this.EXPIRATION_MS / 1000);

		await this.redisClient.set(
			passwordResetTokenKey(this.REDIS_KEY, tokenHash),
			`${account.id}:${markOf(account)}`,
			'EX',
			expirationSeconds,
		);
		// Redis: SET ... GET swaps atomically.
		const previousHash = await this.redisClient.set(
			passwordResetAccountKey(this.REDIS_KEY, account.id),
			tokenHash,
			'EX',
			expirationSeconds,
			'GET',
		);
		if (previousHash) await this.redisClient.del(passwordResetTokenKey(this.REDIS_KEY, previousHash));
		return token;
	}

	private _createUrl(email: string, token: string) {
		return createWebUrl('/reset-password', this.WEB_BASE_URL, {email, token});
	}
}
