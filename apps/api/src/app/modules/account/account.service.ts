import {Injectable, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {INVALID_PASSWORD_CODE} from '@wisp/contracts';
import argon2 from 'argon2';
import {QueryFailedError, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {codedException} from '@core/errors/coded-exception';
import {INVALID_PASSWORD} from '@modules/auth/api/constants/api-messages.constants';

import {Account} from './account.entity';

/** PostgreSQL's `unique_violation`: another request stored the same unique value first. */
export function isUniqueViolation(error: unknown): boolean {
	return error instanceof QueryFailedError && (error.driverError as {code?: string}).code === '23505';
}

@Injectable()
export class AccountService {
	constructor(
		@InjectRepository(Account)
		private readonly accountRepository: Repository<Account>,
		private readonly configurationService: ConfigurationService,
	) {}

	async findById(id: Account['id']) {
		const account = await this.accountRepository.findOneBy({id});

		if (!account) {
			throw new NotFoundException(`Account not found.`);
		}
		return account;
	}

	/** Serializes writes that read the account row first, such as email changes and settings saves. */
	async withLockedAccount<T>(
		id: Account['id'],
		action: (account: Account, repository: Repository<Account>) => Promise<T>,
	): Promise<T> {
		return this.accountRepository.manager.transaction(async (manager) => {
			const repository = manager.getRepository(Account);
			const account = await repository.findOne({where: {id}, lock: {mode: 'pessimistic_write'}});
			if (!account) throw new NotFoundException('Account not found.');
			return action(account, repository);
		});
	}

	async findByEmail(email: Account['email']) {
		return await this.accountRepository.findOneBy({email});
	}

	/** False when the account was confirmed first: a confirmed account's password changes only through its owner. */
	async replaceUnconfirmedPassword(id: Account['id'], password: Account['password']): Promise<boolean> {
		const result = await this.accountRepository.update(
			{id, isEmailVerified: false},
			{password, passwordChangedAt: new Date()},
		);
		return result.affected === 1;
	}

	/** False when the password changed since it was checked, so a confirmation never keeps a password it didn't check. */
	async confirmEmail(id: Account['id'], checkedPassword: Account['password']): Promise<boolean> {
		const result = await this.accountRepository.update(
			{id, password: checkedPassword, isEmailVerified: false},
			{isEmailVerified: true},
		);
		return result.affected === 1;
	}

	emailExists(email: Account['email'], repository: Repository<Account>): Promise<boolean> {
		return repository.existsBy({email});
	}

	hashPassword(password: string): Promise<Account['password']> {
		return argon2.hash(password);
	}

	isPasswordValid(hash: Account['password'], password: Account['password']): Promise<boolean> {
		return argon2.verify(hash, password);
	}

	/** Confirms a signed-in account's password; a wrong one is a 401 that names it, unlike a missing session. */
	async verifyPassword(hash: Account['password'], password: Account['password']) {
		if (!(await this.isPasswordValid(hash, password))) {
			throw codedException(401, INVALID_PASSWORD_CODE, INVALID_PASSWORD);
		}
	}

	/** A new account: bank sync from `BANK_SYNC_DEFAULT`, every other column its default. */
	async save(fields: Pick<Account, 'email' | 'password' | 'timeZone' | 'signUpRef' | 'signUpReferrer'>) {
		const bankSyncEnabled = this.configurationService.get('BANK_SYNC_DEFAULT');
		return this.accountRepository.save(
			this.accountRepository.create({...fields, name: '', bankSyncEnabled, passwordChangedAt: new Date()}),
		);
	}

	/**
	 * One write under the account's row lock, so overlapping saves agree on which one turned AI categorization on and a
	 * refused save leaves the switch unchanged.
	 */
	async updateSettings(
		id: Account['id'],
		updates: Partial<Pick<Account, 'name' | 'timeZone' | 'aiCategorizationEnabled' | 'monthStartDay'>>,
	): Promise<{account: Account; turnedOnAiCategorization: boolean}> {
		return this.withLockedAccount(id, async (account, repository) => {
			await repository.update({id}, updates);
			// Rows wait only for the AI; with it off, no read may show them as waiting.
			if (updates.aiCategorizationEnabled === false)
				await repository.manager.query(
					`UPDATE "bank_transactions" t SET "categoryWaitingUntil" = NULL
					FROM "bank_accounts" a JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
					WHERE a."id" = t."bankAccountId" AND c."accountId" = $1 AND t."categoryWaitingUntil" IS NOT NULL`,
					[id],
				);
			return {
				account: await repository.findOneByOrFail({id}),
				turnedOnAiCategorization: !account.aiCategorizationEnabled && updates.aiCategorizationEnabled === true,
			};
		});
	}

	async updateFields(id: Account['id'], updates: Partial<Account>): Promise<void> {
		await this.accountRepository.update({id}, updates);
	}
}
