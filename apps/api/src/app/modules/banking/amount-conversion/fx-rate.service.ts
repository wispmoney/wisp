import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {ECB_CURRENCIES} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {safeErrorName} from '@core/errors/safe-error-name';
import {addDays} from '@core/time/days';

import {
	FX_RATE_MAX_AGE_DAYS,
	isBusinessDay,
	normalizeCurrency,
	toWeekday,
} from './bank-transaction-amount-conversion.utils';
import {BankTransactionFxRate, type FxRateProvider} from './bank-transaction-fx-rate.entity';

const ECB_DATA_API_URL = 'https://data-api.ecb.europa.eu/service/data/EXR';
const FRANKFURTER_RATES_URL = 'https://api.frankfurter.dev/v2/rates';
const REQUEST_TIMEOUT_MS = 15_000;
// ECB: at most 5 days pass between publications (Easter, or Christmas next to a weekend).
const MAX_ECB_PUBLICATION_GAP_DAYS = 5;

class RateSourceError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'RateSourceError';
	}
}

type FxRateRow = Pick<BankTransactionFxRate, 'currency' | 'rateDate' | 'rateToEur' | 'provider'>;
type DayRange = {fromDate: string; toDate: string};

@Injectable()
export class FxRateService {
	private readonly logger = new Logger(FxRateService.name);

	constructor(
		@InjectRepository(BankTransactionFxRate)
		private readonly fxRateRepository: Repository<BankTransactionFxRate>,
	) {}

	async ensureRates(currencies: Iterable<string>, fromDate: string, toDate: string): Promise<void> {
		for (const rawCurrency of new Set(currencies)) {
			const currency = normalizeCurrency(rawCurrency);
			if (!currency || currency === 'EUR') continue;
			if (await this.hasCoverage(currency, fromDate, toDate)) continue;

			for (const {provider, ...days} of splitBySource(currency, {fromDate, toDate})) {
				try {
					const rates = await this.fetchRates(provider, currency, days);
					if (rates.length > 0) await this.fxRateRepository.upsert(rates, ['currency', 'rateDate']);
				} catch (error) {
					const reason = error instanceof RateSourceError ? error.message : safeErrorName(error);
					this.logger.warn(`Historical FX rate fetch failed for ${currency}: ${reason}`);
				}
			}
		}
	}

	async ensureLatestRates(currencies: Iterable<string>, latestExpectedDate: string): Promise<void> {
		for (const rawCurrency of new Set(currencies)) {
			const currency = normalizeCurrency(rawCurrency);
			if (!currency || currency === 'EUR') continue;

			const latest = await this.fxRateRepository
				.createQueryBuilder('fxRate')
				.select(`to_char(MAX(fxRate.rateDate), 'YYYY-MM-DD')`, 'rateDate')
				.where('fxRate.currency = :currency', {currency})
				.getRawOne<{rateDate: string | null}>();
			const latestDate = latest?.rateDate ?? null;
			if (latestDate && latestDate >= latestExpectedDate) continue;

			await this.ensureRates(
				[currency],
				latestDate ?? addDays(latestExpectedDate, -FX_RATE_MAX_AGE_DAYS),
				latestExpectedDate,
			);
		}
	}

	// apps/api/docs/reporting-currency.md, "Converting amounts": a gap longer than any ECB leaves means the range is fetched again.
	private async hasCoverage(currency: string, rawFromDate: string, rawToDate: string): Promise<boolean> {
		const fromDate = toWeekday(rawFromDate, 1);
		const toDate = toWeekday(rawToDate, -1);
		if (fromDate > toDate) return true;
		const {
			rows: [coverage],
		} = await rawQuery<{minimumDate: string | null; maximumDate: string | null; hasGap: boolean}>(
			this.fxRateRepository.manager,
			`WITH stored AS (
				SELECT "rateDate", LAG("rateDate") OVER (ORDER BY "rateDate") AS "previousDate"
				FROM "bank_transaction_fx_rates"
				WHERE "currency" = $1
			)
			SELECT
				to_char(MIN("rateDate"), 'YYYY-MM-DD') AS "minimumDate",
				to_char(MAX("rateDate"), 'YYYY-MM-DD') AS "maximumDate",
				COALESCE(BOOL_OR(
					"rateDate" - "previousDate" > $4 AND "rateDate" > $2::date AND "previousDate" < $3::date
				), FALSE) AS "hasGap"
			FROM stored`,
			[currency, fromDate, toDate, MAX_ECB_PUBLICATION_GAP_DAYS],
		);
		return Boolean(
			coverage?.minimumDate &&
			coverage.maximumDate &&
			coverage.minimumDate <= fromDate &&
			coverage.maximumDate >= toDate &&
			!coverage.hasGap,
		);
	}

	private fetchRates(provider: FxRateProvider, currency: string, days: DayRange): Promise<FxRateRow[]> {
		return provider === 'ECB' ? this.fetchEcbRates(currency, days) : this.fetchFrankfurterRates(currency, days);
	}

	private async fetchEcbRates(currency: string, {fromDate, toDate}: DayRange): Promise<FxRateRow[]> {
		const query = new URLSearchParams({startPeriod: fromDate, endPeriod: toDate, format: 'csvdata'});
		const response = await fetch(`${ECB_DATA_API_URL}/D.${currency}.EUR.SP00.A?${query.toString()}`, {
			headers: {Accept: 'text/csv'},
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (!response.ok) throw new RateSourceError(`ECB responded with HTTP ${response.status}`);

		return this.parseEcbCsv(await response.text(), currency);
	}

	private parseEcbCsv(csv: string, currency: string): FxRateRow[] {
		const lines = csv.split(/\r?\n/).filter((line) => line.length > 0);
		if (lines.length < 2) return [];
		const headers = lines[0].split(',');
		const dateIndex = headers.indexOf('TIME_PERIOD');
		const valueIndex = headers.indexOf('OBS_VALUE');
		if (dateIndex < 0 || valueIndex < 0) throw new RateSourceError('ECB response omitted rate columns');

		return lines.slice(1).flatMap((line) => {
			const fields = line.split(',');
			return rateRow('ECB', currency, fields[dateIndex], fields[valueIndex]);
		});
	}

	private async fetchFrankfurterRates(currency: string, {fromDate, toDate}: DayRange): Promise<FxRateRow[]> {
		const query = new URLSearchParams({base: 'EUR', quotes: currency, from: fromDate, to: toDate});
		const response = await fetch(`${FRANKFURTER_RATES_URL}?${query.toString()}`, {
			headers: {Accept: 'application/json'},
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (!response.ok) throw new RateSourceError(`Frankfurter responded with HTTP ${response.status}`);
		const reply: unknown = await response.json();
		if (!Array.isArray(reply)) throw new RateSourceError('Frankfurter response is not a list');

		return (reply as Array<{date?: unknown; quote?: unknown; rate?: unknown}>)
			.filter(({quote}) => quote === currency)
			.flatMap(({date, rate}) => rateRow('FRANKFURTER', currency, String(date), String(rate)))
			.filter(({rateDate}) => rateDate >= fromDate && isBusinessDay(rateDate));
	}
}

function splitBySource(currency: string, {fromDate, toDate}: DayRange): Array<DayRange & {provider: FxRateProvider}> {
	if (!Object.hasOwn(ECB_CURRENCIES, currency)) return [{provider: 'FRANKFURTER', fromDate, toDate}];
	const lastEcbDate = ECB_CURRENCIES[currency];
	if (lastEcbDate === null || toDate <= lastEcbDate) return [{provider: 'ECB', fromDate, toDate}];
	if (fromDate > lastEcbDate) return [{provider: 'FRANKFURTER', fromDate, toDate}];
	return [
		{provider: 'ECB', fromDate, toDate: lastEcbDate},
		{provider: 'FRANKFURTER', fromDate: addDays(lastEcbDate, 1), toDate},
	];
}

function rateRow(
	provider: FxRateProvider,
	currency: string,
	rateDate: string | undefined,
	rateToEur: string | undefined,
): FxRateRow[] {
	const rate = Number(rateToEur);
	if (!rateDate || !rateToEur || !/^\d{4}-\d{2}-\d{2}$/.test(rateDate) || !Number.isFinite(rate) || rate <= 0)
		return [];
	return [{currency, rateDate, rateToEur, provider}];
}
