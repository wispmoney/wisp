import {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

// apps/api/docs/auth-and-sessions.md, "Account deletion and queued jobs": the account's row stays locked while its job is added.
export function addAccountJob(
	manager: EntityManager,
	accountId: Account['id'],
	add: () => Promise<unknown>,
): Promise<void> {
	return manager.transaction(async (transaction) => {
		const account = await transaction.findOne(Account, {
			select: {id: true},
			where: {id: accountId},
			lock: {mode: 'for_key_share'},
		});
		if (account) await add();
	});
}
