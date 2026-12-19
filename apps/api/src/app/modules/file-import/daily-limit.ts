import {EntityManager, EntityTarget, FindManyOptions, MoreThan} from 'typeorm';

import {Account} from '@modules/account/account.entity';

const DAY_MS = 24 * 60 * 60 * 1000;

type OwnedRow = {id: string; accountId: Account['id']; createdAt: Date};

export async function lockOwner(manager: EntityManager, ownerId: Account['id']): Promise<void> {
	await manager.query('SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [ownerId]);
}

export async function dailyLimitRetryAt<T extends OwnedRow>(
	manager: EntityManager,
	entity: EntityTarget<T>,
	ownerId: Account['id'],
	max: number,
): Promise<Date | null> {
	await lockOwner(manager, ownerId);
	const recent = await manager.getRepository(entity).find({
		select: {id: true, createdAt: true},
		where: {accountId: ownerId, createdAt: MoreThan(new Date(Date.now() - DAY_MS))},
		order: {createdAt: 'ASC'},
	} as FindManyOptions<T>);
	return recent.length < max ? null : new Date(recent[recent.length - max].createdAt.getTime() + DAY_MS);
}
