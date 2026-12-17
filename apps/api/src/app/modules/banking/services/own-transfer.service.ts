import {Injectable, Logger} from '@nestjs/common';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {safeErrorName} from '../banking.utils';
import {CategorizationScheduler} from '../categorization/categorization-scheduler.service';
import {leaveEditedRowsOutOfUndo, lockOwnerCorrections} from '../corrections/correction-records';
import {recomputeOwnTransfersAndCategories} from '../own-transfer/own-transfer-category';
import type {OwnTransferOverride} from '../own-transfer/own-transfer-detection';
import {lockOwnTransfers, recognizesOwnTransfer} from '../own-transfer/own-transfer-recompute';

@Injectable()
export class OwnTransferService {
	private readonly logger = new Logger(OwnTransferService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly categorizationService: CategorizationScheduler,
	) {}

	/**
	 * Recomputes the whole history in the same transaction, so both legs of a pair change together. Marking a row
	 * automatic recognition already counts, or unmarking one it doesn't, keeps no decision, so Wisp's pairing applies.
	 */
	async updateOverride(
		ownerId: Account['id'],
		transactionId: string,
		override: OwnTransferOverride | null,
	): Promise<boolean> {
		const requeuedIds = await this.dataSource.transaction(async (manager) => {
			await lockOwnerCorrections(manager, ownerId);
			await lockOwnTransfers(manager, ownerId);
			const stored =
				override !== null &&
				(await recognizesOwnTransfer(manager, ownerId, transactionId)) !== (override === 'MARKED')
					? override
					: null;
			const [updated] = await manager.query<[Array<{id: string; changed: boolean}>, number]>(
				`WITH earlier AS (SELECT "id", "ownTransferOverride" FROM "bank_transactions" WHERE "id" = $2)
				UPDATE "bank_transactions" transaction SET "ownTransferOverride" = $1
				FROM "bank_accounts" account, "bank_connections" connection, earlier
				WHERE transaction."id" = $2 AND account."id" = transaction."bankAccountId"
					AND connection."id" = account."bankConnectionId" AND connection."accountId" = $3
					AND earlier."id" = transaction."id"
				RETURNING transaction."id", earlier."ownTransferOverride" IS DISTINCT FROM $1 AS "changed"`,
				[stored, transactionId, ownerId],
			);
			if (updated.length === 0) return null;
			await leaveEditedRowsOutOfUndo(
				manager,
				ownerId,
				updated.filter(({changed}) => changed).map(({id}) => id),
			);

			return (await recomputeOwnTransfersAndCategories(manager, ownerId)).requeuedIds;
		});
		if (requeuedIds === null) return false;
		// Rows that stopped being own transfers go back to the model once the transaction has committed.
		if (requeuedIds.length === 0) return true;
		try {
			await this.categorizationService.enqueueForTransactions(requeuedIds);
		} catch (error) {
			this.logger.warn(`Former own-transfer categorization enqueue failed: ${safeErrorName(error)}`);
		}
		return true;
	}
}
