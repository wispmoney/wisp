import {Injectable, NotFoundException} from '@nestjs/common';
import type {BankAccountBalanceSource} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {BANKING_ACCOUNT_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {BalanceFromBankException} from '../errors/balance-from-bank.exception';
import {
	BalanceAnchor,
	FILE_ANCHOR_MAX_DAYS,
	FileAnchor,
	StatedBalanceRow,
	findFileAnchor,
	newerBalanceAnchor,
} from '../file-account-balance';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';
import {ImportedRowRecordsRegistry} from './imported-row-records';

/** The balance type of an imported-files account's balance: a closing balance, from the file or the owner. */
export const FILE_ACCOUNT_BALANCE_TYPE = 'CLBD';

export type FileAccountBalance = Pick<BankAccount, 'currentBalanceAmount' | 'currentBalanceType' | 'balanceUpdatedAt'>;

/**
 * The balance of an account that exists only from imported files. It is the anchor amount plus every row booked
 * after the anchor's day, reported as of midnight UTC of the later of that day and the newest booking day, so the
 * balance trend rebuilds history from it like a synced account's. The anchor is the newer (`newerBalanceAnchor`) of
 * the newest balance the account's files state (an unambiguous end-of-day balance of its stored rows,
 * `findFileAnchor`, or a statement's closing balance an import recorded for it, the rows' on the same day) and the
 * balance the owner stated, dated the day they stated it.
 */
@Injectable()
export class FileAccountBalanceService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
	) {}

	/** Dated the owner's today in their time zone. Refuses an account of a bank connection: bank sync reports its balance. */
	async setStatedBalance(
		owner: Pick<Account, 'id' | 'timeZone'>,
		connectionId: BankConnection['id'],
		bankAccountId: BankAccount['id'],
		amount: string,
	): Promise<void> {
		// Checked before any lock, so an account of a syncing bank is refused at once.
		const owned = await this.dataSource.getRepository(BankAccount).findOne({
			where: {id: bankAccountId, bankConnection: {id: connectionId, accountId: owner.id}},
			relations: {bankConnection: true},
		});
		if (!owned) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
		if (owned.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE) throw new BalanceFromBankException();
		await this.dataSource.transaction(async (manager) => {
			// Imports and import removals lock the imported-files connection, so its rows stay as read.
			const connection = await manager.getRepository(BankConnection).findOne({
				where: {id: connectionId, accountId: owner.id, provider: BANK_CONNECTION_PROVIDERS.FILE},
				lock: {mode: 'pessimistic_write'},
			});
			const account =
				connection &&
				(await manager
					.getRepository(BankAccount)
					.findOne({where: {id: owned.id, bankConnection: {id: connection.id}}}));
			// Only an import or connection removal committing in between gets here.
			if (!account) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			await manager
				.getRepository(BankAccount)
				.update(
					{id: account.id},
					{statedBalanceAmount: amount, statedBalanceDate: dateInTimeZone(new Date(), owner.timeZone)},
				);
			await this.recompute(manager, owner.id, account.id);
		});
	}

	async recompute(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<FileAccountBalance | null> {
		const account = await manager.getRepository(BankAccount).findOne({
			where: {id: bankAccountId, bankConnection: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE}},
		});
		if (!account) return null;
		const anchor = await this.findAnchor(manager, ownerId, account);
		const fields: FileAccountBalance = anchor
			? await this.balanceFrom(manager, account.id, anchor)
			: {currentBalanceAmount: null, currentBalanceType: null, balanceUpdatedAt: null};
		await manager.getRepository(BankAccount).update({id: account.id}, fields);
		return fields;
	}

	/**
	 * The imported-files accounts whose balance may anchor on a closing balance an import recorded under the
	 * connection states; removing the connection removes those imports, so the caller recomputes them after
	 * (`recomputeAll`), in the same transaction.
	 */
	async findAnchoredByConnection(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
	): Promise<BankAccount['id'][]> {
		return this.importedRowRecords.records.findAccountsWithClosingBalances(manager, ownerId, connectionId);
	}

	async recomputeAll(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountIds: readonly BankAccount['id'][],
	): Promise<void> {
		if (bankAccountIds.length === 0) return;
		// Imports and import removals lock it, so its rows stay as read.
		const connection = await manager.getRepository(BankConnection).findOne({
			where: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
			lock: {mode: 'pessimistic_write'},
		});
		if (!connection) return;
		for (const id of bankAccountIds) await this.recompute(manager, ownerId, id);
	}

	/** Where each account's balance comes from and the day it was stated, for accounts already scoped to their owner. */
	async findBalanceSources(
		manager: EntityManager,
		ownerId: Account['id'],
		accounts: readonly (Pick<
			BankAccount,
			'id' | 'currentBalanceAmount' | 'statedBalanceAmount' | 'statedBalanceDate'
		> & {provider: string})[],
	): Promise<Map<BankAccount['id'], {source: BankAccountBalanceSource; date: string | null} | null>> {
		const sources = new Map<BankAccount['id'], {source: BankAccountBalanceSource; date: string | null} | null>();
		for (const account of accounts) {
			if (account.currentBalanceAmount === null) sources.set(account.id, null);
			else if (account.provider !== BANK_CONNECTION_PROVIDERS.FILE)
				sources.set(account.id, {source: 'bank', date: null});
			else {
				const anchor = await this.findAnchor(manager, ownerId, account);
				sources.set(account.id, anchor && {source: anchor.source, date: anchor.date});
			}
		}
		return sources;
	}

	private async findAnchor(
		manager: EntityManager,
		ownerId: Account['id'],
		account: Pick<BankAccount, 'id' | 'statedBalanceAmount' | 'statedBalanceDate'>,
	): Promise<BalanceAnchor | null> {
		return newerBalanceAnchor(
			await this.findFileAnchor(manager, ownerId, account.id),
			account.statedBalanceAmount !== null && account.statedBalanceDate !== null
				? {date: account.statedBalanceDate, amount: account.statedBalanceAmount}
				: null,
		);
	}

	/**
	 * The account's file anchor: the newer of its rows' (`findRowAnchor`) and the newest closing balance its imports
	 * recorded, the rows' on the same day.
	 */
	private async findFileAnchor(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<FileAnchor | null> {
		const rowAnchor = await this.findRowAnchor(manager, bankAccountId);
		const statement = await this.importedRowRecords.records.findNewestClosingBalance(
			manager,
			ownerId,
			bankAccountId,
		);
		if (!statement) return rowAnchor;
		return rowAnchor && rowAnchor.date >= statement.date ? rowAnchor : statement;
	}

	private async findRowAnchor(manager: EntityManager, bankAccountId: BankAccount['id']): Promise<FileAnchor | null> {
		const rows: StatedBalanceRow[] = await manager.query(
			`SELECT to_char(t."bookingDate", 'YYYY-MM-DD') AS "bookingDate", t."amount"::text AS "amount",
				t."balanceAfterAmount"::text AS "balanceAfter"
			FROM "bank_transactions" t
			WHERE t."bankAccountId" = $1 AND t."balanceAfterAmount" IS NOT NULL AND t."bookingDate" IN (
				SELECT DISTINCT d."bookingDate" FROM "bank_transactions" d
				WHERE d."bankAccountId" = $1 AND d."balanceAfterAmount" IS NOT NULL AND d."bookingDate" IS NOT NULL
				ORDER BY d."bookingDate" DESC
				LIMIT $2
			)`,
			[bankAccountId, FILE_ANCHOR_MAX_DAYS],
		);
		return findFileAnchor(rows);
	}

	/** The anchor plus the rows booked after its day, summed exactly in PostgreSQL. */
	private async balanceFrom(
		manager: EntityManager,
		bankAccountId: BankAccount['id'],
		anchor: FileAnchor,
	): Promise<FileAccountBalance> {
		const [{amount, reported}]: Array<{amount: string; reported: string}> = await manager.query(
			`SELECT ($3::numeric + COALESCE(SUM(t."amount") FILTER (WHERE t."bookingDate" > $2::date), 0))::text AS "amount",
				to_char(GREATEST($2::date, MAX(t."bookingDate")), 'YYYY-MM-DD') AS "reported"
			FROM "bank_transactions" t
			WHERE t."bankAccountId" = $1`,
			[bankAccountId, anchor.date, anchor.amount],
		);
		return {
			currentBalanceAmount: amount,
			currentBalanceType: FILE_ACCOUNT_BALANCE_TYPE,
			balanceUpdatedAt: new Date(`${reported}T00:00:00.000Z`),
		};
	}
}
