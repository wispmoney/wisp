import {BadRequestException, Inject, Injectable, Logger} from '@nestjs/common';
import type {PendingEmailChange as PendingEmailChangeResponse} from '@wisp/contracts';
import Redis from 'ioredis';
import ms from 'ms';
import crypto from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {EmailService} from '@core/email/email.service';
import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';
import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {AccountService, isUniqueViolation} from '@modules/account/account.service';
import {
	addressInUseNoticesKey,
	emailChangeKey,
	hashSecret,
	signupCodeKey,
	signupCodeSendsKey,
} from '@modules/account/auth-secret-keys';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {
	EMAIL_ALREADY_VERIFIED,
	EMAIL_CHANGE_SUCCESS,
	EMAIL_INVALID_TOKEN,
	EMAIL_VERIFICATION_SENT,
} from '../api/constants/api-messages.constants';
import {PasswordResetService} from './password-reset.service';

type PendingEmailChange = {tokenHash: string; email: Account['email']};

export const EMAIL_CHANGE_VERIFICATION_SUBJECT = 'Confirm your new Wisp email';
export const EMAIL_CHANGED_SUBJECT = 'Your Wisp email was changed';
export const SIGN_UP_ATTEMPT_SUBJECT = 'You already have a Wisp account';
export const EMAIL_CHANGE_ATTEMPT_SUBJECT = 'Someone tried to use your email on another Wisp account';

/** Notices to an address's owner that someone tried to use it; past these, attempts go unreported. */
const ADDRESS_IN_USE_NOTICE_WINDOWS = [
	{limit: 1, windowMs: 60 * 60 * 1000},
	{limit: 3, windowMs: 24 * 60 * 60 * 1000},
];

const SIGNUP_CODE_SEND_WINDOWS = [
	{limit: 1, windowMs: 60 * 1000},
	{limit: 5, windowMs: 24 * 60 * 60 * 1000},
];

/** Wrong guesses a signup code survives; the last one deletes it, so only a resent code works. */
export const SIGNUP_CODE_MAX_ATTEMPTS = 5;

/**
 * Checks a signup code atomically: a match consumes it, a miss counts an attempt and deletes the
 * code on the last allowed one. KEYS[1] is the code hash, ARGV the submitted hash and the limit.
 */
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
	private readonly logger = new Logger(EmailVerifierService.name);
	private readonly EXPIRATION_MS: number;
	private readonly REDIS_KEY;
	private readonly WEB_BASE_URL;
	/** Hash of a random secret with the same cost as real passwords, checked when the address has no account. */
	private readonly dummyPasswordHash: Promise<string>;

	constructor(
		@Inject(REDIS) private readonly redisClient: Redis,
		private readonly configService: ConfigurationService,
		private readonly emailService: EmailService,
		private readonly accountService: AccountService,
		private readonly passwordResetService: PasswordResetService,
		private readonly limiter: SlidingWindowLimiter,
		private readonly twoFactorService: TwoFactorService,
	) {
		this.EXPIRATION_MS = ms(this.configService.get('EMAIL_VERIFICATION_EXPIRATION') as ms.StringValue);
		this.REDIS_KEY = this.configService.get('EMAIL_VERIFICATION_REDIS_KEY');
		this.WEB_BASE_URL = this.configService.get('WEB_BASE_URL');
		this.dummyPasswordHash = accountService.hashPassword(crypto.randomBytes(32).toString('base64url'));
	}

	/**
	 * Confirms the address when both the code and the sign-up password match. Asking for the password means a second
	 * sign-up with an unconfirmed address can't leave its own password on an account the inbox's owner then confirms.
	 * A wrong password counts as a wrong guess of the code, and an unknown address costs the same password check.
	 */
	async verifySignup(code: string, email: Account['email'], password: Account['password']) {
		const account = await this.accountService.findByEmail(email);
		const isPasswordValid = await this.accountService.isPasswordValid(
			account?.password ?? (await this.dummyPasswordHash),
			password,
		);
		if (!account) {
			throw new BadRequestException(EMAIL_INVALID_TOKEN);
		}

		const matched = await this.redisClient.eval(
			CHECK_SIGNUP_CODE_SCRIPT,
			1,
			signupCodeKey(this.REDIS_KEY, account.id),
			isPasswordValid ? hashSecret(code) : '',
			SIGNUP_CODE_MAX_ATTEMPTS,
		);
		if (matched !== 1 || !(await this.accountService.confirmEmail(account.id, account.password))) {
			throw new BadRequestException(EMAIL_INVALID_TOKEN);
		}
		return await this.accountService.findById(account.id);
	}

	/** Every address takes the same limits and gets the same reply. */
	async resendWelcomeEmail(email: Account['email']) {
		await this.limiter.take(signupCodeSendsKey(this.REDIS_KEY, email), SIGNUP_CODE_SEND_WINDOWS);
		const account = await this.accountService.findByEmail(email);
		if (account && !account.isEmailVerified) await this.sendWelcomeEmail(account);
		return {message: EMAIL_VERIFICATION_SENT};
	}

	async sendWelcomeEmail(account: Account) {
		const {email, name, isEmailVerified} = account;

		if (isEmailVerified) {
			throw new BadRequestException(EMAIL_ALREADY_VERIFIED);
		}

		const code = await this._createCode(account.id);
		const verificationUrl = this._createUrl('/verify-email', {email, code});
		const expiration = ms(this.EXPIRATION_MS, {long: true});

		await this.emailService.send(
			{
				to: email,
				subject: 'Confirm your email for Wisp',
				template: 'welcome',
				context: {name, verificationUrl, code, expiration},
			},
			account.id,
		);

		return {message: EMAIL_VERIFICATION_SENT};
	}

	/** Sent in place of telling the person who tried; the limits keep repeated attempts from flooding the owner's inbox. */
	async sendAddressInUseNotice(owner: Account, attempt: 'sign-up' | 'email-change') {
		const waitMs = await this.limiter.takeOrGetWait(
			addressInUseNoticesKey(this.REDIS_KEY, owner.email),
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
	) {
		await this.twoFactorService.confirmIdentity(account, currentPassword, twoFactorCode);
		const owner = await this.accountService.findByEmail(newEmail);
		if (owner) {
			if (owner.id !== account.id) await this.sendAddressInUseNotice(owner, 'email-change');
			return {message: EMAIL_VERIFICATION_SENT};
		}

		const token = await this.accountService.withLockedAccount(account.id, () =>
			this._createEmailChangeToken(account.id, newEmail),
		);
		const verificationUrl = this._createUrl('/verify-email-change', {email: newEmail, token});
		const expiration = ms(this.EXPIRATION_MS, {long: true});

		await this.emailService.send(
			{
				to: newEmail,
				subject: EMAIL_CHANGE_VERIFICATION_SUBJECT,
				template: 'verify-new-email',
				context: {name: account.name, verificationUrl, expiration},
			},
			account.id,
		);
		return {message: EMAIL_VERIFICATION_SENT};
	}

	async verifyEmailChange(account: Account, token: string, newEmail: Account['email']) {
		const previousAccount = await this.accountService.withLockedAccount(account.id, async (current, repository) => {
			const key = emailChangeKey(this.REDIS_KEY, account.id);
			const pending = await this._getPendingEmailChange(key);
			if (pending?.tokenHash !== hashSecret(token) || pending.email !== newEmail) {
				throw new BadRequestException(EMAIL_INVALID_TOKEN);
			}

			// On the lock's own connection: requests waiting on this lock hold the others.
			if (await this.accountService.emailExists(newEmail, repository)) {
				throw new BadRequestException(EMAIL_INVALID_TOKEN);
			}
			try {
				await repository.update({id: current.id}, {email: newEmail});
			} catch (error) {
				// Each confirmation locks only its own account, so two can race for one free address.
				if (isUniqueViolation(error)) throw new BadRequestException(EMAIL_INVALID_TOKEN);
				throw error;
			}
			await this.redisClient.del(key);
			return current;
		});

		// A reset link sent to the old address must not outlive the change.
		await this.passwordResetService.revokeForAccount(account.id);

		// The change is committed. A queue failure must not report a failed verification to the user.
		try {
			await this.emailService.send(
				{
					to: previousAccount.email,
					subject: EMAIL_CHANGED_SUBJECT,
					template: 'email-changed',
					context: {name: previousAccount.name, oldEmail: previousAccount.email, newEmail},
				},
				account.id,
			);
		} catch {
			this.logger.warn('Email changed, but the old-address notification could not be queued.');
		}
		return {message: EMAIL_CHANGE_SUCCESS};
	}
	async findPendingEmailChange(accountId: Account['id']): Promise<PendingEmailChangeResponse> {
		const key = emailChangeKey(this.REDIS_KEY, accountId);
		const pending = await this._getPendingEmailChange(key);
		// Negative once the key expired between the two reads.
		const expiresInMs = pending ? await this.redisClient.pttl(key) : -1;
		if (!pending || expiresInMs < 0) return {pending: null};
		return {pending: {email: pending.email, expiresAt: new Date(Date.now() + expiresInMs).toISOString()}};
	}

	/** Under the account lock: a confirmation that already checked the link commits before the cancel answers. */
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
		const expirationSeconds = Math.floor(this.EXPIRATION_MS / 1000);

		await this.redisClient
			.multi()
			.del(key)
			.hset(key, 'codeHash', hashSecret(code), 'attempts', 0)
			.expire(key, expirationSeconds)
			.exec();
		return code;
	}

	private async _createEmailChangeToken(accountId: Account['id'], email: Account['email']) {
		const token: string = crypto.randomUUID();
		const pending: PendingEmailChange = {tokenHash: hashSecret(token), email};

		const expirationSeconds = Math.floor(this.EXPIRATION_MS / 1000);
		await this.redisClient.set(
			emailChangeKey(this.REDIS_KEY, accountId),
			JSON.stringify(pending),
			'EX',
			expirationSeconds,
		);
		return token;
	}

	private async _getPendingEmailChange(key: string): Promise<PendingEmailChange | null> {
		const value = await this.redisClient.get(key);
		return value ? (JSON.parse(value) as PendingEmailChange) : null;
	}
}
