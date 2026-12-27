import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays, earlierDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {balanceMoment} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from './bank-account-balance.entity';
import type {BankSyncFailure} from './bank-sync-failure';
import {BankSyncRun} from './bank-sync-run.entity';

export type AccountSync = {through: string; balances: BankAccountBalance[]};

type AccountBefore = {ownerId: Account['id']; bankAccountId: BankAccount['id']; day: string};

@Injectable()
export class LastAccountSyncService {
	// apps/api/docs/bank-sync-and-alerts.md, "The last sync of an account": the newest one that brought this account's balance and all its payments, whatever happened to other accounts.
	async findBefore(manager: EntityManager, before: AccountBefore): Promise<AccountSync | null> {
		const {ownerId, bankAccountId, day} = before;
		const failedPayments: Array<Pick<BankSyncFailure, 'kind' | 'bankAccountId'>> = [
			{kind: 'transactions', bankAccountId},
		];
		const run = await manager
			.getRepository(BankSyncRun)
			.createQueryBuilder('run')
			.innerJoin(BankAccountBalance, 'brought', 'brought.bankSyncRunId = run.id')
			.select('run.id', 'id')
			.addSelect(`to_char(run.requestedTo, 'YYYY-MM-DD')`, 'through')
			.where('brought.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 'brought."bankAccountId"'), {ownerId})
			.andWhere('run.requestedTo < :day', {day})
			.andWhere('brought.observedAt < :latestFinish', {latestFinish: addDays(day, 1)})
			.andWhere(`NOT (COALESCE(run.failures, '[]'::jsonb) @> :failedPayments::jsonb)`, {
				failedPayments: JSON.stringify(failedPayments),
			})
			.orderBy('brought.observedAt', 'DESC')
			.limit(1)
			.getRawOne<{id: string; through: string}>();
		if (!run) return this.findByPayments(manager, before);
		const balances = await manager
			.getRepository(BankAccountBalance)
			.createQueryBuilder('brought')
			.where({bankAccountId, bankSyncRunId: run.id})
			.andWhere(ownedBankAccountSql(':ownerId', 'brought."bankAccountId"'), {ownerId})
			.getMany();
		return {through: run.through, balances};
	}

	private async findByPayments(
		manager: EntityManager,
		{ownerId, bankAccountId, day}: AccountBefore,
	): Promise<AccountSync | null> {
		const row = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(`to_char(MAX(t.bookingDate), 'YYYY-MM-DD')`, 'through')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('t.importId IS NULL')
			.andWhere('t.bookingDate < :dayBefore', {dayBefore: addDays(day, -1)})
			.andWhere('(t.createdAt AT TIME ZONE :timeZone)::date < :day', {timeZone: APP_TIME_ZONE, day})
			.getRawOne<{through: string | null}>();
		return row?.through ? {through: row.through, balances: []} : null;
	}
}

// apps/api/docs/bank-sync-and-alerts.md, "The last sync of an account": the last day whose bookings the balance holds, never after the sync that brought it.
export function balanceDay(
	{
		balanceType,
		lastChangeDateTime,
		referenceDate,
	}: Pick<BankAccountBalance, 'balanceType' | 'lastChangeDateTime' | 'referenceDate'>,
	syncedThrough: string,
): string {
	const moment = balanceMoment(balanceType);
	if (moment === 'opening') return addDays(earlierDate(referenceDate ?? syncedThrough, syncedThrough), -1);
	const changedOn = lastChangeDateTime && dateInAppTimeZone(lastChangeDateTime);
	const told = moment === 'closing' ? (referenceDate ?? changedOn) : (changedOn ?? referenceDate);
	return earlierDate(told ?? syncedThrough, syncedThrough);
}
