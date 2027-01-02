import {Injectable} from '@nestjs/common';
import type {BankAccountBalanceSource} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {laterDate} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {sqlPending} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {BalanceFromBankError} from '../errors/balance-from-bank.error';
import {bankAccountNotFound} from '../errors/banking.error';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {periodWithCurrent, readRemovedBankPeriods, settledPeriods} from '../sync/removed-bank-periods';
import {earliestSentDay} from '../sync/sync-coverage';
import {ImportedRowRecordsRegistry, type ListedPendingPayment} from '../transactions/imported-row-records';
import {updateOwnedAccount} from '../update-owned-account';
import {
	BalanceAnchor,
	FILE_ANCHOR_MAX_DAYS,
	FileAnchor,
	StatedBalanceRow,
	findFileAnchor,
	newerBalanceAnchor,
	newestFileAnchor,
	sumOf,
} from './file-account-balance';

const FILE_ACCOUNT_BALANCE_TYPE = 'CLBD';

export type FileAccountBalance = Pick<BankAccount, 'currentBalanceAmount' | 'currentBalanceType' | 'balanceUpdatedAt'>;

type StatedAccount = Pick<BankAccount, 'id' | 'statedBalanceAmount' | 'statedBalanceDate' | 'removedBankPeriods'>;

type BalanceSource = {source: BankAccountBalanceSource; date: string | null};

export async function findOwnedFileAccount(
	manager: EntityManager,
	ownerId: Account['id'],
	connectionId: BankConnection['id'],
	bankAccountId: BankAccount['id'],
	refusal: () => Error,
): Promise<BankAccount> {
	const owned = await manager.getRepository(BankAccount).findOne({
		where: {id: bankAccountId, bankConnection: {id: connectionId, accountId: ownerId}},
		relations: {bankConnection: true},
	});
	if (!owned) throw bankAccountNotFound();
	if (owned.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE) throw refusal();
	return owned;
}

@Injectable()
export class FileAccountBalanceService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
	) {}

	async setStatedBalance(
		owner: Pick<Account, 'id' | 'timeZone'>,
		connectionId: BankConnection['id'],
		bankAccountId: BankAccount['id'],
		amount: string,
	): Promise<void> {
		const owned = await findOwnedFileAccount(
			this.dataSource.manager,
			owner.id,
			connectionId,
			bankAccountId,
			() => new BalanceFromBankError(),
		);
		await this.dataSource.transaction(async (manager) => {
			const connection = await manager.getRepository(BankConnection).findOne({
				where: {id: connectionId, accountId: owner.id, provider: BANK_CONNECTION_PROVIDERS.FILE},
				lock: {mode: 'pessimistic_write'},
			});
			const account =
				connection &&
				(await manager
					.getRepository(BankAccount)
					.findOne({where: {id: owned.id, bankConnection: {id: connection.id}}}));
			if (!account) throw bankAccountNotFound();
			const kept = readRemovedBankPeriods(account.removedBankPeriods);
			await updateOwnedAccount(manager, owner.id, account.id, {
				statedBalanceAmount: amount,
				statedBalanceDate: dateInTimeZone(new Date(), owner.timeZone),
				removedBankPeriods: kept.length > 0 ? settledPeriods(kept) : null,
			});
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
			? await this.balanceFrom(manager, ownerId, account, anchor)
			: {currentBalanceAmount: null, currentBalanceType: null, balanceUpdatedAt: null};
		await updateOwnedAccount(manager, ownerId, account.id, fields);
		return fields;
	}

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
		const connection = await manager.getRepository(BankConnection).findOne({
			where: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
			lock: {mode: 'pessimistic_write'},
		});
		if (!connection) return;
		for (const id of bankAccountIds) await this.recompute(manager, ownerId, id);
	}

	async findBalanceSources(
		manager: EntityManager,
		ownerId: Account['id'],
		accounts: readonly (StatedAccount & Pick<BankAccount, 'currentBalanceAmount'> & {provider: string})[],
	): Promise<Map<BankAccount['id'], BalanceSource | null>> {
		const sources = new Map<BankAccount['id'], BalanceSource | null>();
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

	async findAnchor(
		manager: EntityManager,
		ownerId: Account['id'],
		account: StatedAccount,
	): Promise<BalanceAnchor | null> {
		return newerBalanceAnchor(
			await this.findFileAnchor(manager, ownerId, account),
			account.statedBalanceAmount !== null && account.statedBalanceDate !== null
				? {
						date: account.statedBalanceDate,
						amount: account.statedBalanceAmount,
						removedAt: periodWithCurrent(readRemovedBankPeriods(account.removedBankPeriods))?.removedAt,
					}
				: null,
		);
	}

	private async findFileAnchor(
		manager: EntityManager,
		ownerId: Account['id'],
		account: StatedAccount,
	): Promise<FileAnchor | null> {
		const {id: bankAccountId} = account;
		const listed = await this.findListedPending(manager, ownerId, account);
		const rowAnchor = await this.findRowAnchor(manager, ownerId, bankAccountId, listed);
		const statement = await this.importedRowRecords.records.findNewestClosingBalance(
			manager,
			ownerId,
			bankAccountId,
		);
		if (!rowAnchor || !statement || rowAnchor.date !== statement.date)
			return newestFileAnchor(rowAnchor, statement);
		const {date: day, importedAt: after} = statement;
		const addedSince = await this.importedRowRecords.records.findAmountImportedAfter(manager, ownerId, {
			bankAccountId,
			day,
			after,
		});
		const listedSince = listed.filter(({bookedOn, importedAt}) => bookedOn === day && importedAt > after);
		const bringsMore =
			!statement.isComplete &&
			rowAnchor.importedAt !== undefined &&
			(await this.hasPaymentsBroughtBetween(manager, ownerId, bankAccountId, listed, {
				day,
				after: rowAnchor.importedAt,
				through: after,
			}));
		return newestFileAnchor(
			{...rowAnchor, addedSince: [addedSince, ...listedSince.map(({amount}) => amount)]},
			{...statement, bringsMore},
		);
	}

	private async hasPaymentsBroughtBetween(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		listed: readonly ListedPendingPayment[],
		{day, after, through}: {day: string; after: string; through: string},
	): Promise<boolean> {
		return (
			listed.some(({bookedOn, importedAt}) => bookedOn === day && importedAt > after && importedAt <= through) ||
			this.importedRowRecords.records.hasPaymentsImportedBetween(manager, ownerId, {
				bankAccountId,
				day,
				after,
				through,
			})
		);
	}

	private async findListedPending(
		manager: EntityManager,
		ownerId: Account['id'],
		{id, removedBankPeriods}: StatedAccount,
	): Promise<ListedPendingPayment[]> {
		if (readRemovedBankPeriods(removedBankPeriods).length === 0) return [];
		return this.importedRowRecords.records.findListedPending(manager, ownerId, id);
	}

	private async findRowAnchor(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		listed: readonly ListedPendingPayment[],
	): Promise<FileAnchor | null> {
		const rows = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(`to_char(t.bookingDate, 'YYYY-MM-DD')`, 'bookingDate')
			.addSelect('t."amount"::text', 'amount')
			.addSelect('t."balanceAfterAmount"::text', 'balanceAfter')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('t.balanceAfterAmount IS NOT NULL')
			.andWhere(
				(query) =>
					`t.bookingDate IN ${query
						.subQuery()
						.select('DISTINCT d.bookingDate')
						.from(BankTransaction, 'd')
						.where('d.bankAccountId = :bankAccountId')
						.andWhere('d.balanceAfterAmount IS NOT NULL')
						.andWhere('d.bookingDate IS NOT NULL')
						.orderBy('d.bookingDate', 'DESC')
						.limit(FILE_ANCHOR_MAX_DAYS)
						.getQuery()}`,
			)
			.getRawMany<StatedBalanceRow>();
		const listedRows = listed.flatMap(({bookedOn, amount, balanceAfter, importedAt}) =>
			balanceAfter === null ? [] : {bookingDate: bookedOn, amount, balanceAfter, importedAt},
		);
		const anchor = findFileAnchor([...rows, ...listedRows]);
		if (!anchor) return null;
		const day = {bankAccountId, day: anchor.date};
		const importedAt = await this.importedRowRecords.records.findBalanceImportTime(manager, ownerId, day);
		const [listedAt] = listedRows
			.filter(({bookingDate}) => bookingDate === anchor.date)
			.map((row) => row.importedAt)
			.sort()
			.reverse();
		return {...anchor, importedAt: laterDate(importedAt ?? '', listedAt ?? '') || undefined};
	}

	private async balanceFrom(
		manager: EntityManager,
		ownerId: Account['id'],
		account: StatedAccount,
		anchor: BalanceAnchor,
	): Promise<FileAccountBalance> {
		const {id: bankAccountId} = account;
		const kept = readRemovedBankPeriods(account.removedBankPeriods);
		const ofCurrent = anchor.source === 'stated' ? periodWithCurrent(kept) : undefined;
		const holdsPending = kept.length === 0 || (ofCurrent !== undefined && !ofCurrent.isBookedOnly);
		const listed = holdsPending ? [] : await this.findListedPending(manager, ownerId, account);
		const sentFrom = ofCurrent?.from && earliestSentDay({from: ofCurrent.from});
		const bookedSince = listed.filter(({day, bookedOn}) => bookedOn > anchor.date || (sentFrom && day >= sentFrom));
		const lastBooked = bookedSince.reduce((last, {bookedOn}) => laterDate(last, bookedOn), anchor.date);
		const {amount, reported} = (await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(
				'((:anchorAmount)::numeric + COALESCE(SUM(t.amount) FILTER (WHERE t.bookingDate > (:anchorDate)::date), 0))::text',
				'amount',
			)
			.addSelect(`to_char(GREATEST((:lastBooked)::date, MAX(t.bookingDate)), 'YYYY-MM-DD')`, 'reported')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(holdsPending ? 'TRUE' : `NOT ${sqlPending('t')}`)
			.setParameters({
				anchorAmount: sumOf([anchor.amount, ...bookedSince.map((payment) => payment.amount)]),
				anchorDate: anchor.date,
				lastBooked,
			})
			.getRawOne<{amount: string; reported: string}>())!;
		return {
			currentBalanceAmount: amount,
			currentBalanceType: FILE_ACCOUNT_BALANCE_TYPE,
			balanceUpdatedAt: new Date(`${reported}T00:00:00.000Z`),
		};
	}
}
