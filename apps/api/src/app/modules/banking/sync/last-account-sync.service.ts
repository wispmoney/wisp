import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays, earlierDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {balanceMoment} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from './bank-account-balance.entity';
import {BankSyncRun} from './bank-sync-run.entity';

export type AccountSync = {through: string; balances: BankAccountBalance[]};

type AccountBefore = {ownerId: Account['id']; bankAccountId: BankAccount['id']; day: string};

@Injectable()
export class LastAccountSyncService {
	// apps/api/docs/bank-sync-and-alerts.md, "The last sync of an account": the newest one that brought this account's balance and all its payments, whatever happened to other accounts.
	async findBefore(manager: EntityManager, before: AccountBefore): Promise<AccountSync | null> {
		const {ownerId, bankAccountId, day} = before;
		const run = await manager
			.getRepository(BankSyncRun)
			.createQueryBuilder('run')
			.select('run.id', 'id')
			.addSelect(`to_char(run.requestedTo, 'YYYY-MM-DD')`, 'through')
			.where(`run.id = ${lastRunSql(':bankAccountId::uuid', ':day::date')}`, {bankAccountId, day})
			.andWhere(ownedBankAccountSql(':ownerId', ':bankAccountId::uuid'), {ownerId})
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

	async findLastDaysBeforeCoverage(manager: EntityManager, ownerId: Account['id']): Promise<Map<string, string>> {
		const [account, day] = ['bank_account."id"', 'bank_account."syncCoveredFrom"'];
		const rows = await manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.leftJoin(BankSyncRun, 'run', `run.id = ${lastRunSql(account, day)}`)
			.select('bank_account.id', 'id')
			.addSelect(
				`to_char(CASE WHEN run.id IS NOT NULL THEN run.requestedTo ELSE (
					SELECT MAX(row."bookingDate") FROM "bank_transactions" row
					WHERE row."bankAccountId" = ${account} AND row."importId" IS NULL AND row."bookingDate" < ${day}
						AND (row."createdAt" AT TIME ZONE :timeZone)::date < ${day}
				) END, 'YYYY-MM-DD')`,
				'through',
			)
			.where(ownedBankAccountSql(':ownerId', account), {ownerId})
			.andWhere('bank_account.syncCoveredFrom IS NOT NULL')
			.setParameter('timeZone', APP_TIME_ZONE)
			.getRawMany<{id: string; through: string | null}>();
		return new Map(rows.flatMap(({id, through}) => (through ? [[id, through]] : [])));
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

function lastRunSql(bankAccountId: string, day: string): string {
	return `(
		SELECT last_run."id" FROM "bank_account_balances" brought
		JOIN "bank_sync_runs" last_run ON last_run."id" = brought."bankSyncRunId"
		WHERE brought."bankAccountId" = ${bankAccountId} AND last_run."requestedTo" < ${day}
			AND brought."observedAt" < ${day} + 1
			AND NOT (COALESCE(last_run."failures", '[]'::jsonb) @> jsonb_build_array(
				jsonb_build_object('kind', 'transactions', 'bankAccountId', ${bankAccountId}::text)
			))
		ORDER BY brought."observedAt" DESC LIMIT 1
	)`;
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
