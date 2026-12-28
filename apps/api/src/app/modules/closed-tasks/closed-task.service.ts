import {Injectable} from '@nestjs/common';
import type {ClosedTask, ClosedTaskRequest} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {isForeignKeyViolation} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {findOwnedConnection} from '@modules/banking/connections/find-owned-connection';
import {bankAccountNotFound, connectionNotFound} from '@modules/banking/errors/banking.error';

import {StoredClosedTask} from './closed-task.entity';

type StoredTask = Pick<StoredClosedTask, 'kind' | 'bankConnectionId' | 'bankAccountId' | 'state' | 'closedAt'>;

function toStored(task: ClosedTaskRequest, closedAt: Date): StoredTask {
	switch (task.kind) {
		case 'bankAccess':
		case 'syncFailing': {
			const {kind, bankConnectionId, ...state} = task;
			return {kind, bankConnectionId, bankAccountId: null, state, closedAt};
		}
		case 'statement': {
			const {kind, bankAccountId, ...state} = task;
			return {kind, bankConnectionId: null, bankAccountId, state, closedAt};
		}
		case 'uncategorized':
		case 'waiting':
		case 'homeScreen': {
			const {kind, ...state} = task;
			return {kind, bankConnectionId: null, bankAccountId: null, state, closedAt};
		}
	}
}

function toClosedTask({kind, bankConnectionId, bankAccountId, state, closedAt}: StoredTask): ClosedTask {
	return {
		kind,
		...(bankConnectionId && {bankConnectionId}),
		...(bankAccountId && {bankAccountId}),
		...state,
		closedAt: closedAt.toISOString(),
	} as ClosedTask;
}

@Injectable()
export class ClosedTaskService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly clock: Clock,
	) {}

	async list(accountId: Account['id']): Promise<ClosedTask[]> {
		const stored = await this.dataSource
			.getRepository(StoredClosedTask)
			.find({where: {accountId}, order: {closedAt: 'ASC', kind: 'ASC', subjectId: 'ASC'}});
		return stored.map(toClosedTask);
	}

	async close(accountId: Account['id'], task: ClosedTaskRequest): Promise<ClosedTask> {
		const stored = toStored(task, this.clock.now());
		const {bankConnectionId, bankAccountId} = stored;
		if (bankConnectionId)
			await findOwnedConnection(this.dataSource.getRepository(BankConnection), accountId, bankConnectionId);
		if (bankAccountId) await this.assertOwnedBankAccount(accountId, bankAccountId);
		const key = {accountId, kind: stored.kind, subjectId: bankConnectionId ?? bankAccountId ?? accountId};
		try {
			const saved = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
				await manager.upsert(StoredClosedTask, {...stored, ...key}, ['accountId', 'kind', 'subjectId']);
				return manager.findOneByOrFail(StoredClosedTask, key);
			});
			return toClosedTask(saved);
		} catch (error) {
			if (!isForeignKeyViolation(error)) throw error;
			throw bankAccountId ? bankAccountNotFound() : connectionNotFound();
		}
	}

	private async assertOwnedBankAccount(accountId: Account['id'], id: BankAccount['id']): Promise<void> {
		const isOwned = await this.dataSource.getRepository(BankAccount).existsBy({id, bankConnection: {accountId}});
		if (!isOwned) throw bankAccountNotFound();
	}
}
