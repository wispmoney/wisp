import {BadRequestException, ConflictException, Injectable, Logger, NotFoundException} from '@nestjs/common';
import type {
	BankAccountJoinCandidate,
	BankAccountJoinMatch,
	BankAccountJoinPair,
	BankAccountJoinRequest,
} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	BANKING_ACCOUNT_JOIN_REPEATED,
	BANKING_ACCOUNT_JOIN_UNAVAILABLE,
	BANKING_ACCOUNT_NOT_FOUND,
} from '../api/constants/banking-messages.constants';
import {BankAccountKeptApart} from '../bank-account-kept-apart.entity';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {nameBankIdentity} from '../bank-identity';
import {safeErrorName} from '../banking.utils';
import {BankAccountJoinUndoService} from '../join-undo/bank-account-join-undo.service';
import {normalizeIban} from '../own-transfer/iban';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {BANK_CONNECTION_PROVIDERS, DESTRUCTIVE_CONNECTION_STATUSES} from './banking-sync.constants';
import {DerivedDataRefreshService} from './derived-data-refresh.service';

type JoinablePair = Omit<BankAccountJoinCandidate, 'importedTransactionCount' | 'importedFrom' | 'importedThrough'>;

/**
 * Which of an owner's imported-files accounts may be the same account as a synced one, and joining them. Hidden
 * accounts are offered too: hiding takes an account out of totals, not out of the owner's history.
 */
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
		const rows: Array<{bankAccountId: string; count: number; from: string | null; through: string | null}> =
			await this.dataSource.query(
				`SELECT row."bankAccountId", COUNT(*)::int AS "count",
					to_char(MIN(row."bookingDate"), 'YYYY-MM-DD') AS "from",
					to_char(MAX(row."bookingDate"), 'YYYY-MM-DD') AS "through"
				FROM "bank_transactions" row
				JOIN "bank_accounts" bank_account ON bank_account."id" = row."bankAccountId"
				JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
				WHERE row."bankAccountId" = ANY($1::uuid[]) AND connection."accountId" = $2
				GROUP BY row."bankAccountId"`,
				[[...new Set(pairs.map(({importedAccountId}) => importedAccountId))], ownerId],
			);
		const byAccount = new Map(rows.map((row) => [row.bankAccountId, row]));
		return pairs.map((pair) => {
			const rowsOf = byAccount.get(pair.importedAccountId);
			return {
				...pair,
				importedTransactionCount: rowsOf?.count ?? 0,
				importedFrom: rowsOf?.from ?? null,
				importedThrough: rowsOf?.through ?? null,
			};
		});
	}

	/**
	 * Refuses (400) an imported account joined twice or a pair both joined and kept apart, (404) an account that is
	 * not the owner's and (409) a pair that is not a current candidate, before anything is written. Each pair then
	 * joins in its own transaction, and the pairs kept apart are stored once every join has: a join refused on the way
	 * leaves the earlier joins and stores no pair. A kept-apart pair of a joined account is not stored, as that
	 * account is gone.
	 */
	async join(ownerId: Account['id'], {join, keepApart}: BankAccountJoinRequest): Promise<void> {
		const pairs = [...join, ...keepApart];
		const joinedIds = new Set(join.map(({importedAccountId}) => importedAccountId));
		if (joinedIds.size !== join.length || keepApart.some((pair) => findPair(join, pair)))
			throw new BadRequestException(BANKING_ACCOUNT_JOIN_REPEATED);
		const ids = [
			...new Set(pairs.flatMap(({importedAccountId, syncedAccountId}) => [importedAccountId, syncedAccountId])),
		];
		if (ids.length > 0) {
			const owned = await this.dataSource.getRepository(BankAccount).count({
				where: ids.map((id) => ({id, bankConnection: {accountId: ownerId}})),
			});
			if (owned !== ids.length) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
		}
		const current = await findJoinablePairs(this.dataSource.manager, ownerId);
		if (!pairs.every((pair) => findPair(current, pair)))
			throw new ConflictException(BANKING_ACCOUNT_JOIN_UNAVAILABLE);

		let joined = 0;
		try {
			for (const pair of join) {
				const {syncedConnectionId} = findPair(current, pair)!;
				await this.historyWriter.write(
					ownerId,
					{syncedConnectionIds: [syncedConnectionId], fileConnection: 'existing'},
					async (write) => {
						// Under the locks: an import, removal or authorization may have changed either account since.
						if (!findPair(await findJoinablePairs(write.manager, ownerId), pair)) {
							throw new ConflictException(BANKING_ACCOUNT_JOIN_UNAVAILABLE);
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
			// Joins committed before a refusal need their derived data decided again too; the refusal stays the answer.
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

/**
 * Pairs of an imported-files account and an account of a bank connection that holds bank data, in one currency:
 * the same IBAN (`iban`), or, for an imported account without one, the same bank (`bank`) and, when both accounts
 * have one, the same cash account type. A synced account an open `iban` pair holds is in no `bank` pair. Pairs the
 * owner kept apart are left out.
 */
async function findJoinablePairs(manager: EntityManager, ownerId: Account['id']): Promise<JoinablePair[]> {
	const accounts = await manager.getRepository(BankAccount).find({
		where: {bankConnection: {accountId: ownerId}},
		relations: {bankConnection: true},
		order: {createdAt: 'ASC', id: 'ASC'},
	});
	const keptApart = await manager.getRepository(BankAccountKeptApart).find({where: {accountId: ownerId}});
	const apart = new Set(keptApart.map((pair) => `${pair.importedBankAccountId}:${pair.syncedBankAccountId}`));
	const imported = accounts.filter(({bankConnection}) => bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE);
	const synced = accounts.filter(({bankConnection}) => isSyncedBank(bankConnection));
	const pairs = imported.flatMap((fileAccount) =>
		synced.flatMap((syncedAccount): JoinablePair[] => {
			if (fileAccount.currency !== syncedAccount.currency) return [];
			if (apart.has(`${fileAccount.id}:${syncedAccount.id}`)) return [];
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
