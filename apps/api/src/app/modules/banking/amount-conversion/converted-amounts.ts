import type {EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, buildPostgresValuesList, chunkArray} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {createOwnerScopedQuery} from '../transactions/bank-transaction-filters';
import {FX_RATE_MAX_AGE_DAYS, convertAmountSql, perEuroRateSql} from './bank-transaction-amount-conversion.utils';

const CONVERSION_INPUT_COLUMNS = [
	['amount', 'numeric'],
	['currency', 'varchar'],
	['transactionDate', 'date'],
	['bookingDate', 'date'],
	['instructedAmount', 'numeric'],
	['instructedCurrency', 'varchar'],
] as const;

export type ConversionInputs = Pick<BankTransaction, 'id' | (typeof CONVERSION_INPUT_COLUMNS)[number][0]>;

function conversionInputsSql(alias: string): string {
	return `ROW(${CONVERSION_INPUT_COLUMNS.map(([column]) => `${alias}."${column}"`).join(', ')})`;
}

const pendingSql = (alias: string) => `${alias}."baseAmountMethod" IS NULL`;
const PENDING_SQL = pendingSql('t');
const UPDATED_ROW = '"bank_transactions"';

const inReportingCurrencySql = (alias: string, reportingCurrency: string) =>
	`${alias}."currency" = ${reportingCurrency}`;
const sameCurrencyAmountSql = (alias: string) => `ROUND(${alias}."amount", 2)`;

// apps/api/docs/reporting-currency.md, "Amount writes": every write here runs under the reporting-currency lock.
export async function copySameCurrencyAmounts(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	transactionIds?: readonly string[],
): Promise<void> {
	if (transactionIds?.length === 0) return;
	const query = manager
		.createQueryBuilder()
		.update(BankTransaction)
		.set({
			amountInBaseCurrency: () => sameCurrencyAmountSql(UPDATED_ROW),
			baseAmountMethod: 'SAME',
			baseAmountRateDate: null,
		})
		.where('"bankAccountId" = :bankAccountId', {bankAccountId})
		.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
		.andWhere(pendingSql(UPDATED_ROW))
		.andWhere(
			inReportingCurrencySql(
				UPDATED_ROW,
				'(SELECT account."baseCurrency" FROM "accounts" account WHERE account."id" = :ownerId)',
			),
		);
	if (transactionIds) query.andWhere('"id" = ANY(:transactionIds::uuid[])', {transactionIds});
	await query.execute();
}

export async function clearStaleConvertedAmounts(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	previousRows: readonly ConversionInputs[],
): Promise<void> {
	const rows = previousRows.map((row) => [row.id, ...CONVERSION_INPUT_COLUMNS.map(([column]) => row[column])]);
	const casts = ['uuid', ...CONVERSION_INPUT_COLUMNS.map(([, cast]) => cast)];
	const columns = ['id', ...CONVERSION_INPUT_COLUMNS.map(([column]) => column)].map((column) => `"${column}"`);
	for (const chunk of chunkArray(rows, BATCH_WRITE_CHUNK_SIZE)) {
		const values = buildPostgresValuesList(chunk, casts);
		await rawQuery(
			manager,
			`UPDATE "bank_transactions" AS t
			SET "amountInBaseCurrency" = NULL, "baseAmountMethod" = NULL, "baseAmountRateDate" = NULL
			FROM (VALUES ${values.sql}) AS previous(${columns.join(', ')})
			WHERE t."bankAccountId" = $${values.parameters.length + 1}
				AND ${ownedBankAccountSql(`$${values.parameters.length + 2}`, 't."bankAccountId"')}
				AND t."id" = previous."id"
				AND t."amountInBaseCurrency" IS NOT NULL
				AND ${conversionInputsSql('t')} IS DISTINCT FROM ${conversionInputsSql('previous')}`,
			[...values.parameters, bankAccountId, ownerId],
		);
	}
}

export async function convertAgainForChange(
	manager: EntityManager,
	ownerId: Account['id'],
	currency: string,
): Promise<boolean> {
	const inReportingCurrency = inReportingCurrencySql(UPDATED_ROW, ':currency');
	await manager
		.createQueryBuilder()
		.update(BankTransaction)
		.set({
			amountInBaseCurrency: () =>
				`CASE WHEN ${inReportingCurrency} THEN ${sameCurrencyAmountSql(UPDATED_ROW)} END`,
			baseAmountMethod: () => `CASE WHEN ${inReportingCurrency} THEN 'SAME' END`,
			baseAmountRateDate: null,
		})
		.where(ownedBankAccountSql(':ownerId'), {ownerId})
		.andWhere(`(${UPDATED_ROW}."baseAmountMethod" IS NOT NULL OR ${inReportingCurrency})`, {currency})
		.execute();
	return createOwnerScopedQuery(manager.getRepository(BankTransaction), ownerId)
		.andWhere(pendingSql('"transaction"'))
		.getExists();
}

export const CONVERSION_RATE_DATE_SQL = `COALESCE(t."transactionDate", t."bookingDate")`;
// apps/api/docs/reporting-currency.md, "Converting amounts": the business date must match `toWeekday`.
const BUSINESS_DATE_SQL = `${CONVERSION_RATE_DATE_SQL} - CASE EXTRACT(ISODOW FROM ${CONVERSION_RATE_DATE_SQL}) WHEN 6 THEN 1 WHEN 7 THEN 2 ELSE 0 END`;

const rateLateral = (alias: string, currency: string) => `
	LEFT JOIN LATERAL (
		SELECT rate."rateToEur", rate."rateDate", rate."provider"
		FROM "bank_transaction_fx_rates" rate
		WHERE rate."currency" = ${currency}
			AND rate."rateDate" BETWEEN candidate."rateDate" - $3::integer AND candidate."rateDate"
		ORDER BY
			(
				rate."rateDate" = candidate."businessDate"
				OR EXISTS (
					SELECT 1 FROM "bank_transaction_fx_rates" later
					WHERE later."currency" = rate."currency" AND later."rateDate" > candidate."rateDate"
				)
			) DESC,
			rate."rateDate" DESC
		LIMIT 1
	) ${alias} ON TRUE`;

const atDailyRateSql = (alias: string) => `${alias}."baseAmountMethod" IN ('ECB', 'FRANKFURTER')`;
const correctableSql = (base: string) => `(
	${atDailyRateSql('t')} AND EXISTS (
		SELECT 1 FROM "bank_transaction_fx_rates" newer
		WHERE newer."currency" IN (t."currency", ${base})
			AND newer."rateDate" > t."baseAmountRateDate"
			AND newer."rateDate" <= ${CONVERSION_RATE_DATE_SQL}
	)
)`;
const TO_CONVERT_SQL = (base: string) => `(${PENDING_SQL} OR ${correctableSql(base)})`;
const unresolvedSql = (base: string) => `(
	${atDailyRateSql('t')}
	AND t."baseAmountRateDate" < ${BUSINESS_DATE_SQL}
	AND EXISTS (
		SELECT 1 FROM (VALUES (t."currency"), (${base})) needed("currency")
		WHERE needed."currency" <> 'EUR' AND NOT EXISTS (
			SELECT 1 FROM "bank_transaction_fx_rates" later
			WHERE later."currency" = needed."currency" AND later."rateDate" > ${CONVERSION_RATE_DATE_SQL}
		)
	)
)`;

export const needsConversionRatesSql = (base: string) => `(${TO_CONVERT_SQL(base)} OR ${unresolvedSql(base)})`;

const CONVERT_OWNER_SQL = `
	WITH candidate AS (
		SELECT
			t."id",
			t."amount",
			t."currency",
			t."instructedCurrency",
			t."instructedAmount",
			${CONVERSION_RATE_DATE_SQL} AS "rateDate",
			${BUSINESS_DATE_SQL}
				AS "businessDate",
			${conversionInputsSql('t')} AS "inputs"
		FROM "bank_transactions" t
		WHERE ${ownedBankAccountSql('$1', 't."bankAccountId"')} AND ${TO_CONVERT_SQL('$2')}
	),
	priced AS (
		SELECT
			candidate.*,
			${perEuroRateSql('candidate."currency"', 'source."rateToEur"')} AS "sourceRate",
			${perEuroRateSql('$2', 'base."rateToEur"')} AS "baseRate",
			LEAST(source."rateDate", base."rateDate") AS "usedRateDate",
			CASE WHEN 'FRANKFURTER' IN (source."provider", base."provider") THEN 'FRANKFURTER' ELSE 'ECB' END
				AS "rateMethod"
		FROM candidate
		${rateLateral('source', 'candidate."currency"')}
		${rateLateral('base', '$2')}
	),
	method AS (
		SELECT
			priced.*,
			CASE
				WHEN ${inReportingCurrencySql('priced', '$2')} THEN 'SAME'
				WHEN priced."instructedCurrency" = $2 AND priced."instructedAmount" IS NOT NULL THEN 'INSTRUCTED'
				WHEN priced."sourceRate" > 0 AND priced."baseRate" > 0 THEN priced."rateMethod"
			END AS "baseAmountMethod"
		FROM priced
	),
	converted AS (
		SELECT
			method."id",
			method."inputs",
			method."baseAmountMethod",
			CASE
				WHEN method."baseAmountMethod" = 'SAME' THEN ${sameCurrencyAmountSql('method')}
				WHEN method."baseAmountMethod" = 'INSTRUCTED'
					THEN ROUND(SIGN(method."amount") * ABS(method."instructedAmount"), 2)
				WHEN ${atDailyRateSql('method')}
					THEN ${convertAmountSql('method."amount"', 'method."sourceRate"', 'method."baseRate"')}
			END AS "amountInBaseCurrency",
			CASE WHEN ${atDailyRateSql('method')} THEN method."usedRateDate" END AS "baseAmountRateDate"
		FROM method
	),
	updated AS (
		UPDATE "bank_transactions" t
		SET
			"amountInBaseCurrency" = converted."amountInBaseCurrency",
			"baseAmountMethod" = converted."baseAmountMethod",
			"baseAmountRateDate" = converted."baseAmountRateDate",
			"updatedAt" = CURRENT_TIMESTAMP
		FROM converted
		WHERE t."id" = converted."id"
			AND ${TO_CONVERT_SQL('$2')}
			AND ${conversionInputsSql('t')} IS NOT DISTINCT FROM converted."inputs"
			AND converted."baseAmountMethod" IS NOT NULL
			AND (t."amountInBaseCurrency", t."baseAmountMethod", t."baseAmountRateDate")
				IS DISTINCT FROM (converted."amountInBaseCurrency", converted."baseAmountMethod", converted."baseAmountRateDate")
		RETURNING 1
	)
	SELECT COUNT(*)::integer AS "count" FROM updated`;

export async function convertOwnerAmounts(
	manager: EntityManager,
	ownerId: Account['id'],
	reportingCurrency: string,
): Promise<number> {
	const {rows} = await rawQuery<{count: number}>(manager, CONVERT_OWNER_SQL, [
		ownerId,
		reportingCurrency,
		FX_RATE_MAX_AGE_DAYS,
	]);
	return rows[0].count;
}
