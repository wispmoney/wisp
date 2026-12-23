import {Injectable, Logger} from '@nestjs/common';
import type {
	BankAccountJoinCandidate,
	BankAccountJoinMatch,
	BankAccountJoinPair,
	BankAccountJoinRequest,
} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {safeErrorName} from '@core/errors/safe-error-name';
import {invalidRequest} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {nameBankIdentity} from '../bank-identity';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS, DESTRUCTIVE_CONNECTION_STATUSES} from '../banking-sync.constants';
import {DerivedDataRefreshService} from '../derived-data-refresh.service';
import {bankAccountNotFound, connectionError} from '../errors/banking.error';
import {BankAccountJoinUndoService} from '../join-undo/bank-account-join-undo.service';
import {normalizeIban} from '../own-transfer/iban';
import {AccountHistoryWriterService} from '../transactions/account-history-writer.service';
import {createOwnerScopedQuery} from '../transactions/bank-transaction-filters';
import {BankAccountKeptApart} from './bank-account-kept-apart.entity';

type JoinablePair = Omit<BankAccountJoinCandidate, 'importedTransactionCount' | 'importedFrom' | 'importedThrough'>;

@Injectable()
export class BankAccountJoinService {
	private readonly logger = new Logger(BankAccountJoinService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly historyWriter: AccountHistoryWriterService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly joinUndos: BankAccountJoinUndoService,
	) {}

	async findCandidates(ownerId: Account['id']): Promise<BankAccountJoinCandidate[]> {
		const pairs = await findJoinablePairs(this.dataSource.manager, ownerId);
		if (pairs.length === 0) return [];
		const rows = await createOwnerScopedQuery(this.dataSource.getRepository(BankTransaction), ownerId)
			.select('transaction.bankAccountId', 'bankAccountId')
			.addSelect('COUNT(*)::int', 'count')
			.addSelect(`to_char(MIN(transaction.bookingDate), 'YYYY-MM-DD')`, 'from')
			.addSelect(`to_char(MAX(transaction.bookingDate), 'YYYY-MM-DD')`, 'through')
			.andWhere('transaction.bankAccountId IN (:...importedAccountIds)', {
				importedAccountIds: [...new Set(pairs.map(({importedAccountId}) => importedAccountId))],
			})
			.groupBy('transaction.bankAccountId')
			.getRawMany<{bankAccountId: string; count: number; from: string | null; through: string | null}>();
		const byAccount = new Map(rows.map((row) => [row.bankAccountId, row]));
		return pairs.map((pair) => {
			const stats = byAccount.get(pair.importedAccountId);
			return {
				...pair,
				importedTransactionCount: stats?.count ?? 0,
				importedFrom: stats?.from ?? null,
				importedThrough: stats?.through ?? null,
			};
		});
	}

	async join(ownerId: Account['id'], {join, keepApart}: BankAccountJoinRequest): Promise<void> {
		const pairs = [...join, ...keepApart];
		const joinedIds = new Set(join.map(({importedAccountId}) => importedAccountId));
		if (joinedIds.size !== join.length)
			throw invalidRequest([{field: 'join', rule: 'Each imported account can be joined into one account only.'}]);
		if (keepApart.some((pair) => findPair(join, pair)))
			throw invalidRequest([{field: 'keepApart', rule: "A pair can't be both joined and kept apart."}]);
		const ids = [
			...new Set(pairs.flatMap(({importedAccountId, syncedAccountId}) => [importedAccountId, syncedAccountId])),
		];
		if (ids.length > 0) {
			const owned = await this.dataSource.getRepository(BankAccount).count({
				where: ids.map((id) => ({id, bankConnection: {accountId: ownerId}})),
			});
			if (owned !== ids.length) throw bankAccountNotFound();
		}
		const current = await findJoinablePairs(this.dataSource.manager, ownerId);
		if (!pairs.every((pair) => findPair(current, pair))) throw connectionError(409, 'join_unavailable');

		let joined = 0;
		try {
			for (const pair of join) {
				const {syncedConnectionId} = findPair(current, pair)!;
				await this.historyWriter.write(
					ownerId,
					{syncedConnectionIds: [syncedConnectionId], fileConnection: 'existing'},
					async (write) => {
						if (!findPair(await findJoinablePairs(write.manager, ownerId), pair)) {
							throw connectionError(409, 'join_unavailable');
						}
						const accounts = write.manager.getRepository(BankAccount);
						const imported = await accounts.findOneOrFail({
							where: {id: pair.importedAccountId, bankConnection: {accountId: ownerId}},
						});
						const synced = await accounts.findOneOrFail({
							where: {id: pair.syncedAccountId, bankConnection: {accountId: ownerId}},
							relations: {bankConnection: true},
						});
						await this.joinUndos.recordJoin(write, {imported, synced}, () =>
							this.historyWriter.joinAccounts(write, {
								imported,
								synced,
								connection: synced.bankConnection,
							}),
						);
					},
				);
				joined += 1;
			}
			const kept = keepApart.filter(({importedAccountId}) => !joinedIds.has(importedAccountId));
			if (kept.length > 0) {
				await this.dataSource
					.createQueryBuilder()
					.insert()
					.into(BankAccountKeptApart)
					.values(
						kept.map(({importedAccountId, syncedAccountId}) => ({
							accountId: ownerId,
							importedBankAccountId: importedAccountId,
							syncedBankAccountId: syncedAccountId,
						})),
					)
					.orIgnore()
					.execute();
			}
		} catch (error) {
			if (joined > 0) {
				await this.derivedDataRefresh
					.refresh(ownerId, {kind: 'removal'})
					.catch((refreshError: unknown) =>
						this.logger.warn(
							`Derived data refresh after a refused join failed: ${safeErrorName(refreshError)}`,
						),
					);
			}
			throw error;
		}
		if (joined > 0) await this.derivedDataRefresh.refresh(ownerId, {kind: 'removal'});
	}
}

function findPair<Pair extends BankAccountJoinPair>(
	pairs: readonly Pair[],
	{importedAccountId, syncedAccountId}: BankAccountJoinPair,
) {
	return pairs.find(
		(pair) => pair.importedAccountId === importedAccountId && pair.syncedAccountId === syncedAccountId,
	);
}

async function findJoinablePairs(manager: EntityManager, ownerId: Account['id']): Promise<JoinablePair[]> {
	const accounts = await manager.getRepository(BankAccount).find({
		where: {bankConnection: {accountId: ownerId}},
		relations: {bankConnection: true},
		order: {createdAt: 'ASC', id: 'ASC'},
	});
	const keptApart = await manager.getRepository(BankAccountKeptApart).find({where: {accountId: ownerId}});
	const apart = new Set(keptApart.map((pair) => pairKey(pair.importedBankAccountId, pair.syncedBankAccountId)));
	const imported = accounts.filter(({bankConnection}) => bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE);
	const synced = accounts.filter(({bankConnection}) => isSyncedBank(bankConnection));
	const pairs = imported.flatMap((fileAccount) =>
		synced.flatMap((syncedAccount): JoinablePair[] => {
			if (fileAccount.currency !== syncedAccount.currency) return [];
			if (apart.has(pairKey(fileAccount.id, syncedAccount.id))) return [];
			const match = matchOf(fileAccount, syncedAccount);
			return match
				? [
						{
							importedAccountId: fileAccount.id,
							syncedAccountId: syncedAccount.id,
							syncedConnectionId: syncedAccount.bankConnection.id,
							match,
						},
					]
				: [];
		}),
	);
	const byIban = new Set(pairs.filter(({match}) => match === 'iban').map(({syncedAccountId}) => syncedAccountId));
	return pairs.filter(({match, syncedAccountId}) => match === 'iban' || !byIban.has(syncedAccountId));
}

function pairKey(importedAccountId: string, syncedAccountId: string): string {
	return `${importedAccountId}:${syncedAccountId}`;
}

function matchOf(fileAccount: BankAccount, syncedAccount: BankAccount): BankAccountJoinMatch | null {
	if (fileAccount.iban) {
		const iban = normalizeIban(fileAccount.iban);
		return iban !== null && iban === normalizeIban(syncedAccount.iban) ? 'iban' : null;
	}
	if (fileAccount.cashAccountType && syncedAccount.cashAccountType) {
		if (fileAccount.cashAccountType !== syncedAccount.cashAccountType) return null;
	}
	const syncedBank = syncedAccount.bankIdentity ?? nameBankIdentity(syncedAccount.bankConnection.aspspName);
	return fileAccount.bankIdentity !== null && fileAccount.bankIdentity === syncedBank ? 'bank' : null;
}

function isSyncedBank(connection: BankConnection): boolean {
	return (
		connection.provider !== BANK_CONNECTION_PROVIDERS.FILE &&
		(DESTRUCTIVE_CONNECTION_STATUSES as readonly string[]).includes(connection.status)
	);
}
