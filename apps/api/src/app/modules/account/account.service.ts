import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {INVALID_PASSWORD_CODE} from '@wisp/contracts';
import argon2 from 'argon2';
import {EntityManager, QueryFailedError, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {emailOf, passwordOf} from '@core/demo/demo-locks';
import {authError} from '@core/errors/wisp.error';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';

import {accountNotFound} from './account-not-found';
import {Account} from './account.entity';

// PostgreSQL: `23505` is `unique_violation`, another request stored the same unique value first.
export function isUniqueViolation(error: unknown): boolean {
	return error instanceof QueryFailedError && (error.driverError as {code?: string}).code === '23505';
}

// PostgreSQL: `23503` is `foreign_key_violation`, another request deleted the row this one refers to.
export function isForeignKeyViolation(error: unknown): boolean {
	return error instanceof QueryFailedError && (error.driverError as {code?: string}).code === '23503';
}

async function withAccountLock<T>(
	manager: EntityManager,
	id: Account['id'],
	action: (account: Account, repository: Repository<Account>) => Promise<T>,
): Promise<T> {
	const repository = manager.getRepository(Account);
	const account = await repository.findOne({where: {id}, lock: {mode: 'pessimistic_write'}});
	if (!account) throw accountNotFound();
	return action(account, repository);
}

@Injectable()
export class AccountService {
	constructor(
		@InjectRepository(Account)
		private readonly accountRepository: Repository<Account>,
		private readonly configurationService: ConfigurationService,
	) {}

	async findById(id: Account['id']) {
		const account = await this.findByIdIfExists(id);

		if (!account) throw accountNotFound();
		return account;
	}

	async findByIdIfExists(id: Account['id']): Promise<Account | null> {
		return this.accountRepository.findOneBy({id});
	}

	async withLockedAccount<T>(
		id: Account['id'],
		action: (account: Account, repository: Repository<Account>) => Promise<T>,
	): Promise<T> {
		return this.accountRepository.manager.transaction((manager) => withAccountLock(manager, id, action));
	}

	async findByEmail(email: string) {
		return await this.accountRepository.findOneBy({email});
	}

	async replaceUnconfirmedPassword(id: Account['id'], password: string): Promise<boolean> {
		const result = await this.accountRepository.update(
			{id, isEmailVerified: false},
			{password, passwordChangedAt: new Date()},
		);
		return result.affected === 1;
	}

	async replacePassword(account: Account, newPassword: string): Promise<boolean> {
		const result = await this.accountRepository.update(
			{id: account.id, email: emailOf(account), password: passwordOf(account)},
			{password: newPassword, passwordChangedAt: new Date()},
		);
		return result.affected === 1;
	}

	async confirmEmail(id: Account['id'], checkedPassword: string): Promise<boolean> {
		const result = await this.accountRepository.update(
			{id, password: checkedPassword, isEmailVerified: false},
			{isEmailVerified: true},
		);
		return result.affected === 1;
	}

	emailExists(email: string, repository: Repository<Account>): Promise<boolean> {
		return repository.existsBy({email});
	}

	hashPassword(password: string): Promise<string> {
		return argon2.hash(password);
	}

	isPasswordValid(hash: string, password: string): Promise<boolean> {
		return argon2.verify(hash, password);
	}

	async verifyPassword(hash: string, password: string) {
		if (!(await this.isPasswordValid(hash, password))) {
			throw authError(401, INVALID_PASSWORD_CODE);
		}
	}

	async save(fields: Pick<Account, 'email' | 'password' | 'timeZone' | 'signUpRef' | 'signUpReferrer'>) {
		const bankSyncEnabled = this.configurationService.get('BANK_SYNC_DEFAULT');
		return this.accountRepository.save(
			this.accountRepository.create({...fields, bankSyncEnabled, passwordChangedAt: new Date()}),
		);
	}

	async updateSettings(
		id: Account['id'],
		updates: Partial<
			Pick<
				Account,
				| 'timeZone'
				| 'aiCategorizationEnabled'
				| 'monthStartDay'
				| 'setupDoneAt'
				| 'statementBankId'
				| 'importReminderStep'
			>
		>,
	): Promise<{account: Account; turnedOnAiCategorization: boolean}> {
		const save = async (account: Account, repository: Repository<Account>) => {
			const setupDoneAt = updates.setupDoneAt && (account.setupDoneAt ?? updates.setupDoneAt);
			await repository.update({id}, {...updates, ...(setupDoneAt && {setupDoneAt})});
			if (updates.aiCategorizationEnabled === false)
				await repository.manager
					.createQueryBuilder()
					.update(BankTransaction)
					.set({...KEEP_UPDATED_AT, categoryWaitingUntil: null})
					.where(ownedBankAccountSql(':id'), {id})
					.andWhere('"categoryWaitingUntil" IS NOT NULL')
					.execute();
			return {
				account: await repository.findOneByOrFail({id}),
				turnedOnAiCategorization: !account.aiCategorizationEnabled && updates.aiCategorizationEnabled === true,
			};
		};
		return transactionWithDeadlockRetry(this.accountRepository.manager.dataSource, (manager) =>
			withAccountLock(manager, id, save),
		);
	}

	async updateFields(id: Account['id'], updates: Partial<Account>): Promise<void> {
		await this.accountRepository.update({id}, updates);
	}
}
