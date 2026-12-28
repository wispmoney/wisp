import {Inject, Injectable} from '@nestjs/common';
import type {PendingEmailChange as PendingEmailChangeResponse} from '@wisp/contracts';
import Redis from 'ioredis';
import ms from 'ms';
import crypto from 'node:crypto';

import {settleAll} from '@core/async/settle-all';
import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {EmailService} from '@core/email/email.service';
import {authError} from '@core/errors/wisp.error';
import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';
import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {AccountService, isUniqueViolation} from '@modules/account/account.service';
import {addressInUseNoticesKey, emailChangeKey, hashSecret, signupCodeKey} from '@modules/account/auth-secret-keys';
import {SecurityEmailService} from '@modules/account/security-email.service';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {AfterAnswerService} from './after-answer.service';
import {EmailLimitsService} from './email-limits.service';
import {PasswordResetService} from './password-reset.service';

type PendingEmailChange = {tokenHash: string; email: Account['email']};

const verificationCodeInvalid = () => authError(400, 'verification_code_invalid');
const emailChangeLinkInvalid = () => authError(400, 'email_change_link_invalid');

export const EMAIL_CHANGE_VERIFICATION_SUBJECT = 'Confirm your new Wisp email';
export const SIGN_UP_ATTEMPT_SUBJECT = 'You already have a Wisp account';
export const EMAIL_CHANGE_ATTEMPT_SUBJECT = 'This email already has a Wisp account';

const ADDRESS_IN_USE_NOTICE_WINDOWS = [
	{limit: 1, windowMs: 60 * 60 * 1000},
	{limit: 3, windowMs: 24 * 60 * 60 * 1000},
];

export const SIGNUP_CODE_MAX_ATTEMPTS = 5;

const CHECK_SIGNUP_CODE_SCRIPT = `
local stored = redis.call('HGET', KEYS[1], 'codeHash')
if not stored then return 0 end
if stored == ARGV[1] then
	redis.call('DEL', KEYS[1])
	return 1
end
if redis.call('HINCRBY', KEYS[1], 'attempts', 1) >= tonumber(ARGV[2]) then
	redis.call('DEL', KEYS[1])
end
return 0
`;

@Injectable()
export class EmailVerifierService {
	private readonly EXPIRATION_SECONDS: number;
	private readonly EXPIRATION_TEXT: string;
	private readonly REDIS_KEY;
	private readonly WEB_BASE_URL;
	private readonly dummyPasswordHash: Promise<string>;

	constructor(
		@Inject(REDIS) private readonly redisClient: Redis,
		private readonly configService: ConfigurationService,
		private readonly emailService: EmailService,
		private readonly accountService: AccountService,
		private readonly passwordResetService: PasswordResetService,
		private readonly sessionService: SessionService,
		private readonly limiter: SlidingWindowLimiter,
		private readonly twoFactorService: TwoFactorService,
		private readonly securityEmailService: SecurityEmailService,
		private readonly emailLimits: EmailLimitsService,
		private readonly afterAnswer: AfterAnswerService,
	) {
		const expirationMs = ms(this.configService.get('EMAIL_VERIFICATION_EXPIRATION') as ms.StringValue);
		this.EXPIRATION_SECONDS = Math.floor(expirationMs / 1000);
		this.EXPIRATION_TEXT = ms(expirationMs, {long: true});
		this.REDIS_KEY = this.configService.get('EMAIL_VERIFICATION_REDIS_KEY');
		this.WEB_BASE_URL = this.configService.get('WEB_BASE_URL');
		this.dummyPasswordHash = accountService.hashPassword(crypto.randomBytes(32).toString('base64url'));
	}

	async verifySignup(code: string, email: Account['email'], password: Account['password']) {
		const account = await this.accountService.findByEmail(email);
		const isPasswordValid = await this.accountService.isPasswordValid(
			account?.password ?? (await this.dummyPasswordHash),
			password,
		);
		if (!account) {
			throw verificationCodeInvalid();
		}

		const matched = await this.redisClient.eval(
			CHECK_SIGNUP_CODE_SCRIPT,
			1,
			signupCodeKey(this.REDIS_KEY, account.id),
			isPasswordValid ? hashSecret(code) : '',
			SIGNUP_CODE_MAX_ATTEMPTS,
		);
		if (matched !== 1) throw verificationCodeInvalid();
		// apps/api/docs/sign-up.md, "Sign-up": confirming first ends every earlier session.
		const generation = await this.sessionService.revokeAllCredentials(account.id, null);
		if (!(await this.accountService.confirmEmail(account.id, account.password))) throw verificationCodeInvalid();
		return {account: await this.accountService.findById(account.id), generation};
	}

	async resendWelcomeEmail(email: Account['email']): Promise<void> {
		await this.emailLimits.takeCodeResend(email);
		this.afterAnswer.run('a new sign-up code', async () => {
			const account = await this.accountService.findByEmail(email);
			if (account && !account.isEmailVerified) await this.sendWelcomeEmail(account);
		});
	}

	async sendWelcomeEmail(account: Account): Promise<void> {
		const {email, isEmailVerified} = account;

		if (isEmailVerified) {
			throw authError(400, 'email_already_verified');
		}

		const code = await this._createCode(account.id);
		const verificationUrl = this._createUrl('/verify-email', {email, code});

		await this.emailService.send(
			{
				to: email,
				subject: 'Confirm your email for Wisp',
				template: 'welcome',
				context: {verificationUrl, code, expiration: this.EXPIRATION_TEXT},
			},
			account.id,
		);
	}

	async sendAddressInUseNotice(owner: Account, attempt: 'sign-up' | 'email-change') {
		const waitMs = await this.limiter.takeOrGetWait(
			addressInUseNoticesKey(this.REDIS_KEY, this.configService.get('SESSION_SECRET'), owner.email),
			ADDRESS_IN_USE_NOTICE_WINDOWS,
		);
		if (waitMs > 0) return;

		const signUp = attempt === 'sign-up';
		await this.emailService.send(
			{
				to: owner.email,
				subject: signUp ? SIGN_UP_ATTEMPT_SUBJECT : EMAIL_CHANGE_ATTEMPT_SUBJECT,
				template: signUp ? 'sign-up-attempt' : 'email-change-attempt',
				context: {email: owner.email, loginUrl: this._createUrl('/login', {})},
			},
			owner.id,
		);
	}

	async requestEmailChange(
		account: Account,
		newEmail: Account['email'],
		currentPassword: Account['password'],
		twoFactorCode: string | undefined,
	): Promise<void> {
		await this.twoFactorService.confirmIdentity(account, currentPassword, twoFactorCode);
		await this.emailLimits.takeEmailChange(account.id, newEmail);

		const token = await this.accountService.withLockedAccount(account.id, async (current) =>
			current.email === newEmail ? null : this._createEmailChangeToken(account.id, newEmail),
		);
		if (!token) return;

		this.afterAnswer.run('the email about an email change', async () => {
			const owner = await this.accountService.findByEmail(newEmail);
			if (owner) await this.sendAddressInUseNotice(owner, 'email-change');
			else await this._sendEmailChangeLink(account, newEmail, token);
		});
	}

	private async _sendEmailChangeLink(account: Account, newEmail: Account['email'], token: string): Promise<void> {
		const verificationUrl = this._createUrl('/verify-email-change', {email: newEmail, token});
		await this.emailService.send(
			{
				to: newEmail,
				subject: EMAIL_CHANGE_VERIFICATION_SUBJECT,
				template: 'verify-new-email',
				context: {verificationUrl, expiration: this.EXPIRATION_TEXT},
			},
			account.id,
		);
	}

	async verifyEmailChange(
		account: Account,
		token: string,
		newEmail: Account['email'],
		userAgent: string | undefined,
	): Promise<void> {
		const previousAccount = await this.accountService.withLockedAccount(account.id, async (current, repository) => {
			const key = emailChangeKey(this.REDIS_KEY, account.id);
			const pending = await this._getPendingEmailChange(key);
			if (pending?.tokenHash !== hashSecret(token) || pending.email !== newEmail) {
				throw emailChangeLinkInvalid();
			}

			if (await this.accountService.emailExists(newEmail, repository)) {
				throw emailChangeLinkInvalid();
			}
			try {
				await repository.update({id: current.id}, {email: newEmail});
			} catch (error) {
				if (isUniqueViolation(error)) throw emailChangeLinkInvalid();
				throw error;
			}
			await this.redisClient.del(key);
			return current;
		});

		await settleAll([
			this.passwordResetService.revokeForAccount(account.id),
			this.securityEmailService.emailChanged(previousAccount, newEmail, userAgent),
		]);
	}

	async findPendingEmailChange(accountId: Account['id']): Promise<PendingEmailChangeResponse> {
		const key = emailChangeKey(this.REDIS_KEY, accountId);
		const pending = await this._getPendingEmailChange(key);
		// Redis: PTTL is negative once the key expired between the two reads.
		const expiresInMs = pending ? await this.redisClient.pttl(key) : -1;
		if (!pending || expiresInMs < 0) return {pending: null};
		return {pending: {email: pending.email, expiresAt: new Date(Date.now() + expiresInMs).toISOString()}};
	}

	async cancelEmailChange(accountId: Account['id']): Promise<void> {
		await this.accountService.withLockedAccount(accountId, async () => {
			await this.redisClient.del(emailChangeKey(this.REDIS_KEY, accountId));
		});
	}

	private _createUrl(path: string, params: Record<string, string>) {
		return createWebUrl(path, this.WEB_BASE_URL, params);
	}

	async discardSignUpCode(accountId: Account['id']) {
		await this.redisClient.del(signupCodeKey(this.REDIS_KEY, accountId));
	}

	private async _createCode(accountId: Account['id']) {
		const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
		const key = signupCodeKey(this.REDIS_KEY, accountId);

		await this.redisClient
			.multi()
			.del(key)
			.hset(key, 'codeHash', hashSecret(code), 'attempts', 0)
			.expire(key, this.EXPIRATION_SECONDS)
			.exec();
		return code;
	}

	private async _createEmailChangeToken(accountId: Account['id'], email: Account['email']) {
		const token: string = crypto.randomUUID();
		const pending: PendingEmailChange = {tokenHash: hashSecret(token), email};

		await this.redisClient.set(
			emailChangeKey(this.REDIS_KEY, accountId),
			JSON.stringify(pending),
			'EX',
			this.EXPIRATION_SECONDS,
		);
		return token;
	}

	private async _getPendingEmailChange(key: string): Promise<PendingEmailChange | null> {
		const value = await this.redisClient.get(key);
		return value ? (JSON.parse(value) as PendingEmailChange) : null;
	}
}
