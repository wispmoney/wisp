import type {BankImportSummary} from '@wisp/contracts';
import type {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankImportDoubtfulRow, type BankImportRowKind} from './bank-import-doubtful-row.entity';
import {BankImport} from './bank-import.entity';
import {ownedImportSql} from './owned-import-sql';

export type OpenRowCounts = Pick<BankImportSummary, 'rowsDoubtful' | 'rowsNotInBank' | 'rowsRemovedBySync'>;

const COUNT_OF_KIND = {
	doubtful: 'rowsDoubtful',
	not_in_bank: 'rowsNotInBank',
	removed_by_sync: 'rowsRemovedBySync',
} as const satisfies Record<BankImportRowKind, keyof OpenRowCounts>;

export async function countOpenRows(
	manager: EntityManager,
	ownerId: Account['id'],
	importIds: readonly BankImport['id'][],
): Promise<Map<BankImport['id'], OpenRowCounts>> {
	const counts = new Map(
		importIds.map((id): [string, OpenRowCounts] => [id, {rowsDoubtful: 0, rowsNotInBank: 0, rowsRemovedBySync: 0}]),
	);
	if (importIds.length === 0) return counts;
	const found = await manager
		.getRepository(BankImportDoubtfulRow)
		.createQueryBuilder('open_row')
		.select('open_row.importId', 'importId')
		.addSelect('open_row.kind', 'kind')
		.addSelect('COUNT(*)::int', 'count')
		.where('open_row.importId = ANY(:importIds::uuid[])', {importIds})
		.andWhere('open_row.resolution IS NULL')
		.andWhere(ownedImportSql(':ownerId', 'open_row."importId"'), {ownerId})
		.groupBy('open_row.importId')
		.addGroupBy('open_row.kind')
		.getRawMany<{importId: string; kind: BankImportRowKind; count: number}>();
	for (const {importId, kind, count} of found) counts.get(importId)![COUNT_OF_KIND[kind]] = count;
	return counts;
}
