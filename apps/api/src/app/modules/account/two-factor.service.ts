import {BadRequestException, ConflictException, Inject, Injectable, UnauthorizedException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {CodedErrorResponse, TwoFactorEnabled, TwoFactorErrorCode, TwoFactorSetup} from '@wisp/contracts';
import Redis from 'ioredis';
import {createCipheriv, createDecipheriv, randomBytes, randomInt} from 'node:crypto';
import {Secret, TOTP} from 'otpauth';
import {IsNull, Not, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';
import {
	TWO_FACTOR_ALREADY_ON,
	TWO_FACTOR_INVALID,
	TWO_FACTOR_REQUIRED,
	TWO_FACTOR_SETUP_EXPIRED,
} from '@modules/auth/api/constants/api-messages.constants';

import {Account} from './account.entity';
import {AccountService} from './account.service';
import {hashSecret, twoFactorSetupKey} from './auth-secret-keys';
import {SecurityEmailService} from './security-email.service';

const ISSUER = 'Wisp';
const SETUP_EXPIRATION_SECONDS = 15 * 60;
const BACKUP_CODE_COUNT = 10;
/** Lower-case letters and digits without the look-alikes 0, 1, l and o. */
const BACKUP_CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const BACKUP_CODE_LENGTH = 10;
const APP_CODE = /^\d{6}$/;

const twoFactorError = (code: TwoFactorErrorCode, message: string, status: 400 | 401) => {
	const body = {
		statusCode: status,
		error: status === 401 ? 'Unauthorized' : 'Bad Request',
		message,
		code,
	} satisfies CodedErrorResponse<TwoFactorErrorCode>;
	return status === 401 ? new UnauthorizedException(body) : new BadRequestException(body);
};

/**
 * Authenticator-app (TOTP) two-factor authentication, its backup codes, and the re-ask before risky actions. The secret is stored
 * encrypted with `TWO_FACTOR_ENCRYPTION_KEY_B64`, so a database copy alone can't make codes.
 */
@Injectable()
export class TwoFactorService {
	private readonly key: Buffer;
	private readonly redisPrefix: string;

	constructor(
		@InjectRepository(Account) private readonly accountRepository: Repository<Account>,
		@Inject(REDIS) private readonly redis: Redis,
		private readonly accountService: AccountService,
		private readonly securityEmailService: SecurityEmailService,
		configService: ConfigurationService,
	) {
		this.key = Buffer.from(configService.get('TWO_FACTOR_ENCRYPTION_KEY_B64'), 'base64');
		this.redisPrefix = configService.get('EMAIL_VERIFICATION_REDIS_KEY');
	}

	isEnabled(account: Account): boolean {
		return Boolean(account.twoFactorSecret);
	}

	/** A new secret for the app, after the password. It replaces any earlier setup that wasn't finished. */
	async startSetup(account: Account, password: string): Promise<TwoFactorSetup> {
		if (this.isEnabled(account)) throw new ConflictException(TWO_FACTOR_ALREADY_ON);
		await this.confirmIdentity(account, password, undefined);
		const secret = new Secret({size: 20});
		await this.redis.set(
			twoFactorSetupKey(this.redisPrefix, account.id),
			this.encrypt(secret.base32),
			'EX',
			SETUP_EXPIRATION_SECONDS,
		);
		return {secret: secret.base32, otpauthUrl: this.totp(secret.base32, account.email).toString()};
	}

	async enable(account: Account, code: string): Promise<TwoFactorEnabled> {
		if (this.isEnabled(account)) throw new ConflictException(TWO_FACTOR_ALREADY_ON);
		const key = twoFactorSetupKey(this.redisPrefix, account.id);
		const pending = await this.redis.get(key);
		if (!pending) throw new BadRequestException(TWO_FACTOR_SETUP_EXPIRED);
		const secret = this.decrypt(pending);
		const step = this.matchingStep(secret, account.email, code.trim());
		if (step === null) throw twoFactorError('two_factor_invalid', TWO_FACTOR_INVALID, 400);

		const backupCodes = Array.from({length: BACKUP_CODE_COUNT}, newBackupCode);
		const result = await this.accountRepository.update(
			{id: account.id, twoFactorSecret: IsNull()},
			{
				twoFactorSecret: this.encrypt(secret),
				twoFactorBackupCodeHashes: backupCodes.map((backupCode) => hashSecret(normalizeBackupCode(backupCode))),
				twoFactorLastStep: String(step),
			},
		);
		if (result.affected !== 1) throw new ConflictException(TWO_FACTOR_ALREADY_ON);
		await this.redis.del(key);
		return {backupCodes};
	}

	async disable(account: Account, password: string, code: string | undefined): Promise<void> {
		await this.confirmIdentity(account, password, code);
		const result = await this.accountRepository.update(
			{id: account.id, twoFactorSecret: Not(IsNull())},
			{twoFactorSecret: null, twoFactorBackupCodeHashes: [], twoFactorLastStep: null},
		);
		if (result.affected === 1) await this.securityEmailService.twoFactorTurnedOff(account);
	}

	/**
	 * The re-ask before a risky action: the password, then the second step when it's on. A wrong password is
	 * `INVALID_PASSWORD`; a missing or wrong code a coded 401.
	 */
	async confirmIdentity(account: Account, password: string, code: string | undefined): Promise<void> {
		await this.accountService.verifyPassword(account.password, password);
		await this.checkCode(account, code);
	}

	/** Passes when two-factor authentication is off, or `code` is an unused app code or backup code, which it uses up. */
	async checkCode(account: Account, code: string | undefined): Promise<void> {
		if (!this.isEnabled(account)) return;
		const submitted = code?.trim() ?? '';
		if (!submitted) throw twoFactorError('two_factor_required', TWO_FACTOR_REQUIRED, 401);
		const accepted = APP_CODE.test(submitted)
			? await this.useAppCode(account, submitted)
			: await this.useBackupCode(account, submitted);
		if (!accepted) throw twoFactorError('two_factor_invalid', TWO_FACTOR_INVALID, 401);
	}

	private async useAppCode(account: Account, code: string): Promise<boolean> {
		const secret = this.decrypt(account.twoFactorSecret!);
		const step = this.matchingStep(secret, account.email, code);
		if (step === null) return false;
		// The step only moves forward, so two requests racing with one code can't both pass.
		const result = await this.accountRepository
			.createQueryBuilder()
			.update(Account)
			.set({twoFactorLastStep: String(step)})
			.where('id = :id', {id: account.id})
			.andWhere('("twoFactorLastStep" IS NULL OR "twoFactorLastStep" < :step)', {step})
			.execute();
		return result.affected === 1;
	}

	private async useBackupCode(account: Account, code: string): Promise<boolean> {
		const hash = hashSecret(normalizeBackupCode(code));
		const result = await this.accountRepository
			.createQueryBuilder()
			.update(Account)
			.set({twoFactorBackupCodeHashes: () => `array_remove("twoFactorBackupCodeHashes", :hash)`})
			.where('id = :id', {id: account.id})
			.andWhere(':hash = ANY("twoFactorBackupCodeHashes")')
			.setParameter('hash', hash)
			.execute();
		return result.affected === 1;
	}

	/** The time step `code` belongs to, allowing one step of clock drift either way, or null. */
	private matchingStep(secret: string, email: string, code: string): number | null {
		const totp = this.totp(secret, email);
		const delta = totp.validate({token: code, window: 1});
		return delta === null ? null : totp.counter() + delta;
	}

	private totp(secret: string, email: string) {
		return new TOTP({issuer: ISSUER, label: email, secret: Secret.fromBase32(secret)});
	}

	private encrypt(value: string): string {
		const iv = randomBytes(12);
		const cipher = createCipheriv('aes-256-gcm', this.key, iv);
		const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
		return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
	}

	private decrypt(value: string): string {
		const payload = Buffer.from(value, 'base64url');
		const decipher = createDecipheriv('aes-256-gcm', this.key, payload.subarray(0, 12));
		decipher.setAuthTag(payload.subarray(12, 28));
		return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8');
	}
}

function newBackupCode(): string {
	const characters = Array.from(
		{length: BACKUP_CODE_LENGTH},
		() => BACKUP_CODE_ALPHABET[randomInt(BACKUP_CODE_ALPHABET.length)],
	).join('');
	return `${characters.slice(0, 5)}-${characters.slice(5)}`;
}

/** Backup codes match without case, spaces or the dash, as people copy them from a note. */
function normalizeBackupCode(code: string): string {
	return code.toLowerCase().replace(/[\s-]/g, '');
}
