import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BANK_SYNC_STATUSES} from '../banking-sync.constants';
import {selectPreferredBalance} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from '../sync/bank-account-balance.entity';
import {BankSyncRun} from '../sync/bank-sync-run.entity';
import {ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {type StatedBalance, type StatedBalances, oneBalancePerDay} from './stated-balances';

type BalanceOwner = Pick<Account, 'id' | 'timeZone'>;

type SyncBreak = Pick<BankAccount, 'currency' | 'currentBalanceType'> & {
	bankAccountId: BankAccount['id'];
	lastSynced: string;
	coveredFrom: string;
};

@Injectable()
export class StatedBalanceService {
	constructor(private readonly importedRowRecords: ImportedRowRecordsRegistry) {}

	async find(manager: EntityManager, owner: BalanceOwner): Promise<StatedBalances> {
		const [statements, breaks] = await Promise.all([
			this.findStatementBalances(manager, owner.id),
			this.findBalancesBeforeBreaks(manager, owner),
		]);
		return {
			balances: [...statements.balances, ...breaks.balances],
			gaps: [...statements.gaps, ...breaks.gaps],
		};
	}

	private async findStatementBalances(manager: EntityManager, ownerId: Account['id']): Promise<StatedBalances> {
		const statements = await this.importedRowRecords.records.findStatements(manager, ownerId);
		return {
			balances: statements.flatMap(({bankAccountId, isLinked, closingBalances}) =>
				isLinked
					? []
					: oneBalancePerDay(
							closingBalances.map(({date, ...balance}) => ({
								...balance,
								bankAccountId,
								day: date,
								reportedByBank: false,
							})),
						),
			),
			gaps: statements.flatMap(({bankAccountId, gaps}) => gaps.map((gap) => ({bankAccountId, ...gap}))),
		};
	}

	private async findBalancesBeforeBreaks(manager: EntityManager, owner: BalanceOwner): Promise<StatedBalances> {
		const found: StatedBalances = {balances: [], gaps: []};
		for (const syncBreak of await this.findSyncBreaks(manager, owner.id)) {
			const {bankAccountId, lastSynced, coveredFrom} = syncBreak;
			const stated = await this.findBalanceBefore(manager, owner, syncBreak);
			if (stated) found.balances.push(stated);
			found.gaps.push({bankAccountId, from: stated?.day ?? lastSynced, to: coveredFrom});
		}
		return found;
	}

	private async findSyncBreaks(manager: EntityManager, ownerId: Account['id']): Promise<SyncBreak[]> {
		const accounts = await manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.select('bank_account.id', 'bankAccountId')
			.addSelect('bank_account.currency', 'currency')
			.addSelect('bank_account.currentBalanceType', 'currentBalanceType')
			.addSelect(`to_char(bank_account.syncCoveredFrom, 'YYYY-MM-DD')`, 'coveredFrom')
			.addSelect(
				`(SELECT to_char(MAX(row."date"), 'YYYY-MM-DD') FROM "bank_transactions" row
				WHERE row."bankAccountId" = bank_account."id" AND row."importId" IS NULL
					AND row."date" < bank_account."syncCoveredFrom")`,
				'lastSynced',
			)
			.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId})
			.andWhere('bank_account.syncCoveredFrom IS NOT NULL')
			.getRawMany<Omit<SyncBreak, 'lastSynced'> & {lastSynced: string | null}>();
		return accounts.flatMap(({lastSynced, ...account}) =>
			lastSynced && lastSynced < addDays(account.coveredFrom, -1) ? {...account, lastSynced} : [],
		);
	}

	private async findBalanceBefore(
		manager: EntityManager,
		{timeZone}: BalanceOwner,
		{bankAccountId, coveredFrom, currency, currentBalanceType}: SyncBreak,
	): Promise<StatedBalance | null> {
		const lastRun = await manager
			.getRepository(BankSyncRun)
			.createQueryBuilder('run')
			.where('run.status = :succeeded', {succeeded: BANK_SYNC_STATUSES.SUCCEEDED})
			.andWhere('(run.startedAt AT TIME ZONE :timeZone)::date < :coveredFrom', {timeZone, coveredFrom})
			.andWhere(
				(query) =>
					`run.bankConnectionId IN ${query
						.subQuery()
						.select('earlier.bankConnectionId')
						.from(BankAccountBalance, 'known')
						.innerJoin('known.bankSyncRun', 'earlier')
						.where('known.bankAccountId = :bankAccountId', {bankAccountId})
						.getQuery()}`,
			)
			.orderBy('run.startedAt', 'DESC')
			.getOne();
		if (!lastRun || !currentBalanceType) return null;
		const stated = selectPreferredBalance(
			await manager
				.getRepository(BankAccountBalance)
				.findBy({bankAccountId, bankSyncRunId: lastRun.id, balanceType: currentBalanceType, currency}),
		);
		if (!stated) return null;
		return {
			bankAccountId,
			day: dateInTimeZone(stated.lastChangeDateTime ?? stated.observedAt, timeZone),
			amount: stated.amount,
			from: null,
			opening: null,
			reportedByBank: true,
		};
	}
}
