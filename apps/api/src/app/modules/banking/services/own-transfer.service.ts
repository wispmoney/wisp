import {Injectable, Logger} from '@nestjs/common';
import {DataSource, EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {safeErrorName} from '../banking.utils';
import {CategorizationScheduler} from '../categorization/categorization-scheduler.service';
import {leaveEditedRowsOutOfUndo, lockOwnerCorrections} from '../corrections/correction-records';
import {recomputeOwnTransfersAndCategories} from '../own-transfer/own-transfer-category';
import type {OwnTransferOverride} from '../own-transfer/own-transfer-detection';
import {lockOwnTransfers, recognizesOwnTransfer} from '../own-transfer/own-transfer-recompute';
import {ownedBankAccountSql} from '../owned-rows-sql';

@Injectable()
export class OwnTransferService {
	private readonly logger = new Logger(OwnTransferService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly categorizationService: CategorizationScheduler,
	) {}

	// apps/api/docs/banking-invariants.md, "Totals and financial events": an override is stored only against recognition, and both legs change in one transaction.
	async updateOverride(
		ownerId: Account['id'],
		transactionId: string,
		override: OwnTransferOverride | null,
	): Promise<boolean> {
		// apps/api/docs/banking-invariants.md, "Ownership": the user-scoped precheck runs before any shared lock.
		if (!(await findOwnedRow(this.dataSource.manager, ownerId, transactionId))) return false;
		const requeuedIds = await this.dataSource.transaction(async (manager) => {
			await lockOwnerCorrections(manager, ownerId);
			await lockOwnTransfers(manager, ownerId);
			if (!(await findOwnedRow(manager, ownerId, transactionId))) return null;
			const stored =
				override !== null &&
				(await recognizesOwnTransfer(manager, ownerId, transactionId)) !== (override === 'MARKED')
					? override
					: null;
			const [updated] = await manager.query<[Array<{id: string}>, number]>(
				`UPDATE "bank_transactions" transaction SET "ownTransferOverride" = $1
				WHERE transaction."id" = $2 AND ${ownedBankAccountSql('$3', 'transaction."bankAccountId"')}
					AND transaction."ownTransferOverride" IS DISTINCT FROM $1
				RETURNING transaction."id"`,
				[stored, transactionId, ownerId],
			);
			if (updated.length === 0) return [];
			const recomputed = await recomputeOwnTransfersAndCategories(manager, ownerId);
			// apps/api/docs/corrections-and-undo.md, "Edits after a correction": every row the recompute changed is the owner's edit too.
			await leaveEditedRowsOutOfUndo(manager, ownerId, [
				...new Set([transactionId, ...recomputed.result.changedIds]),
			]);
			return recomputed.requeuedIds;
		});
		if (requeuedIds === null) return false;
		// apps/api/docs/derived-data-writes.md, "Writes": rows that stop being own transfers are enqueued after the commit.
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
	const rows = await manager.query<unknown[]>(
		`SELECT 1 FROM "bank_transactions" transaction
		WHERE transaction."id" = $1 AND ${ownedBankAccountSql('$2', 'transaction."bankAccountId"')}`,
		[transactionId, ownerId],
	);
	return rows.length > 0;
}
