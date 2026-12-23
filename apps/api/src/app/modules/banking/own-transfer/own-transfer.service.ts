import {Injectable, Logger} from '@nestjs/common';
import {DataSource, EntityManager} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {safeErrorName} from '@core/errors/safe-error-name';
import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {CategorizationScheduler} from '../categorization/categorization-scheduler.service';
import {leaveEditedRowsOutOfUndo, lockOwnerCorrections} from '../corrections/correction-records';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {recomputeOwnTransfersAndCategories} from './own-transfer-category';
import {OWN_TRANSFER_OVERRIDES, type OwnTransferOverride} from './own-transfer-detection';
import {lockOwnTransfers, recognizesOwnTransfer} from './own-transfer-recompute';

@Injectable()
export class OwnTransferService {
	private readonly logger = new Logger(OwnTransferService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly categorizationService: CategorizationScheduler,
	) {}

	async updateOverride(
		ownerId: Account['id'],
		transactionId: string,
		override: OwnTransferOverride | null,
	): Promise<boolean> {
		if (!(await findOwnedRow(this.dataSource.manager, ownerId, transactionId))) return false;
		const requeuedIds = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
			await lockOwnerCorrections(manager, ownerId);
			await lockOwnTransfers(manager, ownerId);
			if (!(await findOwnedRow(manager, ownerId, transactionId))) return null;
			const stored =
				override !== null &&
				(await recognizesOwnTransfer(manager, ownerId, transactionId)) !==
					(override === OWN_TRANSFER_OVERRIDES.MARKED)
					? override
					: null;
			const {affected} = await manager
				.createQueryBuilder()
				.update(BankTransaction)
				.set({...KEEP_UPDATED_AT, ownTransferOverride: stored})
				.where('"id" = :transactionId', {transactionId})
				.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
				.andWhere('"ownTransferOverride" IS DISTINCT FROM :stored', {stored})
				.execute();
			if (!affected) return [];
			const recomputed = await recomputeOwnTransfersAndCategories(manager, ownerId);
			await leaveEditedRowsOutOfUndo(manager, ownerId, [
				...new Set([transactionId, ...recomputed.result.changedIds]),
			]);
			return recomputed.requeuedIds;
		});
		if (requeuedIds === null) return false;
		if (requeuedIds.length === 0) return true;
		try {
			await this.categorizationService.enqueueForTransactions(requeuedIds);
		} catch (error) {
			this.logger.warn(`Former own-transfer categorization enqueue failed: ${safeErrorName(error)}`);
		}
		return true;
	}
}

async function findOwnedRow(manager: EntityManager, ownerId: Account['id'], transactionId: string): Promise<boolean> {
	return manager
		.getRepository(BankTransaction)
		.createQueryBuilder('transaction')
		.where('transaction.id = :transactionId', {transactionId})
		.andWhere(ownedBankAccountSql(':ownerId', '"transaction"."bankAccountId"'), {ownerId})
		.getExists();
}
