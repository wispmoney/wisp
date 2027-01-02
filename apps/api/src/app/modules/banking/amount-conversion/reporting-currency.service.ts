import {Injectable, Logger} from '@nestjs/common';
import {REPORTING_CURRENCIES, type ReportingCurrency} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {safeErrorName} from '@core/errors/safe-error-name';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {Account, BaseCurrencyState} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {sqlPending} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {reportingCurrencyError} from '../errors/banking.error';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {SQL_HIDDEN_ACCOUNT, SQL_INTERNAL, createOwnerScopedQuery} from '../transactions/bank-transaction-filters';
import {BankTransactionAmountConversionQueueService} from './bank-transaction-amount-conversion.queue.service';
import {convertAgainForChange} from './converted-amounts';
import {lockReportingCurrencyForChange} from './reporting-currency';

const SUGGESTION_WINDOW_DAYS = 90;

const SUPPORTED: ReadonlySet<string> = new Set(REPORTING_CURRENCIES);

@Injectable()
export class ReportingCurrencyService {
	private readonly logger = new Logger(ReportingCurrencyService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly conversionQueue: BankTransactionAmountConversionQueueService,
	) {}

	async get(ownerId: Account['id'], now = new Date()): Promise<ReportingCurrency> {
		const manager = this.dataSource.manager;
		const account = await manager.getRepository(Account).findOneByOrFail({id: ownerId});
		const connectedCurrencies = await findConnectedCurrencies(manager, ownerId);
		const state = account.baseCurrencyState;
		const currencyUnavailable =
			account.baseCurrency !== null &&
			!SUPPORTED.has(account.baseCurrency) &&
			connectedCurrencies.some((currency) => currency !== account.baseCurrency);
		const setupRequired = state === 'SETUP_PENDING' || currencyUnavailable;
		const suggestion =
			setupRequired && (account.baseCurrency === null || currencyUnavailable)
				? await this.findSuggestion(manager, ownerId, now, account.baseCurrency)
				: null;
		const first = connectedCurrencies.filter(
			(currency) => SUPPORTED.has(currency) && !(currencyUnavailable && currency === account.baseCurrency),
		);
		return {
			currency: account.baseCurrency,
			confirmed: state === 'CONFIRMED' && !currencyUnavailable,
			setupRequired,
			currencyUnavailable,
			suggestion,
			connectedCurrencies,
			options: [
				...first,
				...REPORTING_CURRENCIES.filter(
					(currency) =>
						!first.includes(currency) && !(currencyUnavailable && currency === account.baseCurrency),
				),
			],
			recalculating: account.baseCurrencyRevision !== account.baseAmountsRevision,
			noteClosedFor: account.currencyNoteClosedFor,
		};
	}

	async choose(ownerId: Account['id'], currency: string): Promise<ReportingCurrency> {
		const revision = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
			await lockReportingCurrencyForChange(manager, ownerId);
			const account = await manager
				.getRepository(Account)
				.findOneOrFail({where: {id: ownerId}, lock: {mode: 'pessimistic_write'}});
			if (!SUPPORTED.has(currency)) throw reportingCurrencyError(400, 'currency_unsupported');
			if (currency === account.baseCurrency) {
				await manager
					.getRepository(Account)
					.update({id: ownerId}, {baseCurrencyState: 'CONFIRMED', currencyNoteClosedFor: currency});
				return null;
			}
			return changeBaseCurrency(manager, ownerId, currency, 'CONFIRMED');
		});
		if (revision !== null) await this.enqueueConversion(ownerId, revision);
		return this.get(ownerId);
	}

	async closeNote(ownerId: Account['id'], currency: string): Promise<void> {
		await this.dataSource
			.getRepository(Account)
			.update({id: ownerId, baseCurrency: currency}, {currencyNoteClosedFor: currency});
	}

	async reconcileSafely(ownerId: Account['id'], {historySettled}: {historySettled: boolean}): Promise<void> {
		try {
			const revision = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
				await lockReportingCurrencyForChange(manager, ownerId);
				const account = await manager
					.getRepository(Account)
					.findOne({where: {id: ownerId}, lock: {mode: 'pessimistic_write'}});
				if (!account) return null;
				const state = account.baseCurrencyState;
				if (state === 'CONFIRMED') return null;
				const currencies = await findConnectedCurrencies(manager, ownerId);
				if (currencies.length === 1) {
					if (account.baseCurrency !== currencies[0]) {
						return changeBaseCurrency(manager, ownerId, currencies[0], 'AUTOMATIC');
					}
					if (state !== 'AUTOMATIC') {
						await manager.getRepository(Account).update({id: ownerId}, {baseCurrencyState: 'AUTOMATIC'});
					}
				} else if (currencies.length > 1 && historySettled && state !== 'SETUP_PENDING') {
					await manager.getRepository(Account).update({id: ownerId}, {baseCurrencyState: 'SETUP_PENDING'});
				} else if (currencies.length === 0 && state === 'SETUP_PENDING') {
					await manager
						.getRepository(Account)
						.update({id: ownerId}, {baseCurrencyState: account.baseCurrency === null ? null : 'AUTOMATIC'});
				}
				return null;
			});
			if (revision !== null) await this.enqueueConversion(ownerId, revision);
			else if (historySettled) await this.enqueueConversion(ownerId, 'rows');
		} catch (error) {
			this.logger.warn(`Reporting currency reconciliation failed: ${safeErrorName(error)}`);
		}
	}

	private async findSuggestion(
		manager: EntityManager,
		ownerId: string,
		now: Date,
		current: string | null,
	): Promise<string | null> {
		const today = dateInAppTimeZone(now);
		const rows = await createOwnerScopedQuery(manager.getRepository(BankTransaction), ownerId)
			.select('"transaction"."currency"', 'currency')
			.addSelect('COUNT(*)::integer', 'count')
			.andWhere(`NOT ${SQL_HIDDEN_ACCOUNT}`)
			.andWhere(`NOT ${sqlPending('"transaction"')}`)
			.andWhere(
				'COALESCE("transaction"."bookingDate", "transaction"."transactionDate") BETWEEN (:from)::date AND (:to)::date',
				{from: addDays(today, -SUGGESTION_WINDOW_DAYS), to: today},
			)
			.andWhere(`NOT ${SQL_INTERNAL}`)
			.andWhere('"transaction"."currency" = ANY(:currencies::text[])', {
				currencies: [...SUPPORTED].filter((currency) => currency !== current),
			})
			.groupBy('"transaction"."currency"')
			.orderBy('"count"', 'DESC')
			.addOrderBy('"transaction"."currency"')
			.limit(2)
			.getRawMany<{currency: string; count: number}>();
		if (rows.length === 0 || rows[1]?.count === rows[0].count) return null;
		return rows[0].currency;
	}

	private async enqueueConversion(ownerId: string, reason: number | 'rows'): Promise<void> {
		try {
			await this.conversionQueue.enqueueConversion(`${ownerId}-${reason}`);
		} catch (error) {
			this.logger.warn(`Amount conversion enqueue failed: ${safeErrorName(error)}`);
		}
	}
}

async function findConnectedCurrencies(manager: EntityManager, ownerId: string): Promise<string[]> {
	const rows = await manager
		.getRepository(BankAccount)
		.createQueryBuilder('bank_account')
		.select('DISTINCT UPPER(BTRIM(bank_account.currency))', 'currency')
		.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId})
		.andWhere('bank_account.isActive = TRUE')
		.andWhere(`BTRIM(bank_account.currency) <> ''`)
		.orderBy('"currency"')
		.getRawMany<{currency: string}>();
	return rows.map(({currency}) => currency);
}

async function changeBaseCurrency(
	manager: EntityManager,
	ownerId: string,
	currency: string,
	state: BaseCurrencyState,
): Promise<number | null> {
	const accounts = manager.getRepository(Account);
	const currencyNoteClosedFor = state === 'CONFIRMED' ? currency : null;
	await accounts.update({id: ownerId}, {baseCurrency: currency, baseCurrencyState: state, currencyNoteClosedFor});
	const toConvert = await convertAgainForChange(manager, ownerId, currency);
	if (!toConvert) {
		await accounts.update({id: ownerId}, {...KEEP_UPDATED_AT, baseAmountsRevision: () => '"baseCurrencyRevision"'});
		return null;
	}
	const result = await accounts
		.createQueryBuilder()
		.update()
		.set({...KEEP_UPDATED_AT, baseCurrencyRevision: () => '"baseCurrencyRevision" + 1'})
		.where('"id" = :ownerId', {ownerId})
		.returning('"baseCurrencyRevision"')
		.execute();
	return (result.raw as Array<Pick<Account, 'baseCurrencyRevision'>>)[0].baseCurrencyRevision;
}
