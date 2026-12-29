import {Injectable, Logger} from '@nestjs/common';
import {DataSource, IsNull, Not} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {DerivedDataRefreshService} from '../derived-data-refresh.service';
import {FX_RATE_MAX_AGE_DAYS, latestExpectedEcbRateDate} from './bank-transaction-amount-conversion.utils';
import {CONVERSION_RATE_DATE_SQL, convertOwnerAmounts, needsConversionRatesSql} from './converted-amounts';
import {FxRateService} from './fx-rate.service';
import {type ReportingOwner, lockReportingCurrencyForAmountWrites} from './reporting-currency';

type PendingCurrency = {
	currency: string;
	fromDate: string | null;
	toDate: string | null;
	count: number;
};

type OwnerWithCurrency = ReportingOwner & {baseCurrency: string};

type OwnerToConvert = Omit<OwnerWithCurrency, 'id'> & {currencies: PendingCurrency[]};

const CURRENCY_SQL = 't."currency"';

@Injectable()
export class BankTransactionAmountConversionService {
	private readonly logger = new Logger(BankTransactionAmountConversionService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly fxRateService: FxRateService,
		private readonly derivedDataRefreshService: DerivedDataRefreshService,
	) {}

	async backfill(now = new Date()): Promise<{scanned: number; converted: number}> {
		const latestExpectedDate = latestExpectedEcbRateDate(now);
		await this.refreshAccountCurrencyRates(latestExpectedDate);

		let scanned = 0;
		let converted = 0;
		for (const [accountId, owner] of await this.findOwnersToConvert()) {
			const {baseCurrency} = owner;
			await this.ensureHistoricalRates(owner.currencies, baseCurrency, latestExpectedDate);

			const count = await this.convertStoredAmounts(accountId, owner);
			if (count === null) continue;
			scanned += owner.currencies.reduce((total, row) => total + row.count, 0);
			converted += count;
		}

		this.logger.debug(`Converted ${converted} of ${scanned} bank transaction amounts.`);
		return {scanned, converted};
	}

	async convertOwner(ownerId: Account['id']): Promise<void> {
		const owner = await this.dataSource.getRepository(Account).findOneOrFail({
			select: {baseCurrency: true, baseCurrencyRevision: true, baseAmountsRevision: true},
			where: {id: ownerId},
		});
		await this.convertStoredAmounts(ownerId, owner);
	}

	private async convertStoredAmounts(
		accountId: Account['id'],
		owner: Pick<Account, 'baseCurrency' | 'baseCurrencyRevision' | 'baseAmountsRevision'>,
	): Promise<number | null> {
		const {baseCurrency} = owner;
		if (!baseCurrency) return null;
		const count = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
			await lockReportingCurrencyForAmountWrites(manager, accountId);
			const current = await manager.getRepository(Account).findOne({
				select: {baseCurrency: true, baseCurrencyRevision: true},
				where: {id: accountId},
			});
			if (current?.baseCurrency !== baseCurrency || current.baseCurrencyRevision !== owner.baseCurrencyRevision)
				return null;
			return convertOwnerAmounts(manager, accountId, baseCurrency);
		});
		if (count === null) return null;
		const changed = owner.baseCurrencyRevision !== owner.baseAmountsRevision;
		await this.derivedDataRefreshService.refresh(accountId, {
			kind: 'converted-amounts',
			amountsConverted: count > 0,
			reportingCurrencyChanged: changed,
		});
		if (changed) {
			await this.dataSource
				.getRepository(Account)
				.update(
					{id: accountId, baseCurrencyRevision: owner.baseCurrencyRevision},
					{...KEEP_UPDATED_AT, baseAmountsRevision: owner.baseCurrencyRevision},
				);
		}
		return count;
	}

	private async refreshAccountCurrencyRates(latestExpectedDate: string): Promise<void> {
		const [accountCurrencies, baseCurrencies] = await Promise.all([
			this.dataSource.getRepository(BankAccount).find({select: {currency: true}, where: {isActive: true}}),
			this.dataSource
				.getRepository(Account)
				.find({select: {baseCurrency: true}, where: {baseCurrency: Not(IsNull())}}),
		]);
		await this.fxRateService.ensureLatestRates(
			[
				...new Set([
					...accountCurrencies.map(({currency}) => currency),
					...baseCurrencies.flatMap(({baseCurrency}) => baseCurrency ?? []),
				]),
			],
			latestExpectedDate,
		);
	}

	private async findOwnersToConvert(): Promise<Map<string, OwnerToConvert>> {
		const rows = await this.dataSource
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.innerJoin('t.bankAccount', 'bank_account')
			.innerJoin('bank_account.bankConnection', 'connection')
			.innerJoin('connection.account', 'owner')
			.select('connection.accountId', 'accountId')
			.addSelect(CURRENCY_SQL, 'currency')
			.addSelect(`to_char(MIN(${CONVERSION_RATE_DATE_SQL}), 'YYYY-MM-DD')`, 'fromDate')
			.addSelect(`to_char(MAX(${CONVERSION_RATE_DATE_SQL}), 'YYYY-MM-DD')`, 'toDate')
			.addSelect('COUNT(*)::integer', 'count')
			.where(needsConversionRatesSql('owner."baseCurrency"'))
			.groupBy('connection.accountId')
			.addGroupBy(CURRENCY_SQL)
			.orderBy('connection.accountId')
			.addOrderBy(CURRENCY_SQL)
			.getRawMany<PendingCurrency & {accountId: string}>();
		const ownerIds = [...new Set(rows.map(({accountId}) => accountId))];
		const owners = await this.dataSource
			.getRepository(Account)
			.createQueryBuilder('account')
			.select('account.id', 'id')
			.addSelect('account.baseCurrency', 'baseCurrency')
			.addSelect('account.baseCurrencyRevision', 'baseCurrencyRevision')
			.addSelect('account.baseAmountsRevision', 'baseAmountsRevision')
			.where('account.baseCurrency IS NOT NULL')
			.andWhere(
				ownerIds.length
					? '(account.baseCurrencyRevision <> account.baseAmountsRevision OR account.id IN (:...ownerIds))'
					: 'account.baseCurrencyRevision <> account.baseAmountsRevision',
				{ownerIds},
			)
			.orderBy('account.id')
			.getRawMany<OwnerWithCurrency>();

		const result = new Map<string, OwnerToConvert>(
			owners.map(({id, ...owner}) => [id, {...owner, currencies: []}]),
		);
		for (const {accountId, ...currency} of rows) result.get(accountId)?.currencies.push(currency);
		return result;
	}

	private async ensureHistoricalRates(
		pending: PendingCurrency[],
		baseCurrency: string,
		latestExpectedDate: string,
	): Promise<void> {
		const foreign = pending.filter(
			(row): row is PendingCurrency & {fromDate: string; toDate: string} =>
				row.currency !== baseCurrency && row.fromDate !== null && row.toDate !== null,
		);
		if (foreign.length === 0) return;

		const fromDate = foreign.reduce((min, row) => (row.fromDate < min ? row.fromDate : min), foreign[0].fromDate);
		const toDate = foreign.reduce((max, row) => (row.toDate > max ? row.toDate : max), foreign[0].toDate);
		const fetchUntil = addDays(toDate, FX_RATE_MAX_AGE_DAYS);
		await this.fxRateService.ensureRates(
			[...foreign.map(({currency}) => currency), baseCurrency],
			addDays(fromDate, -FX_RATE_MAX_AGE_DAYS),
			fetchUntil < latestExpectedDate ? fetchUntil : latestExpectedDate,
		);
	}
}
