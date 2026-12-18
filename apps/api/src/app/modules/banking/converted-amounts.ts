import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from './bank-account.entity';
import type {BankTransaction} from './bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, buildPostgresValuesList, chunkArray} from './banking.utils';
import {
	FX_RATE_MAX_AGE_DAYS,
	convertEcbAmountSql,
	ecbRateSql,
} from './services/bank-transaction-amount-conversion.utils';

// docs/reporting-currency.md, "Reporting currency": callers hold the reporting-currency lock.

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

const PENDING_SQL = `t."baseAmountMethod" IS NULL`;

const inReportingCurrencySql = (alias: string, reportingCurrency: string) =>
	`${alias}."currency" = ${reportingCurrency}`;
const sameCurrencyAmountSql = (alias: string) => `ROUND(${alias}."amount", 2)`;

export async function copySameCurrencyAmounts(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	transactionIds?: readonly string[],
): Promise<void> {
	if (transactionIds?.length === 0) return;
	await manager.query(
		`UPDATE "bank_transactions" AS t
		SET "amountInBaseCurrency" = ${sameCurrencyAmountSql('t')}, "baseAmountMethod" = 'SAME',
			"baseAmountRateDate" = NULL, "updatedAt" = CURRENT_TIMESTAMP
		FROM "bank_accounts" bank_account
		INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		INNER JOIN "accounts" account ON account."id" = connection."accountId"
		WHERE bank_account."id" = $1 AND account."id" = $2
			AND t."bankAccountId" = bank_account."id"
			AND t."baseAmountMethod" IS NULL
			AND ${inReportingCurrencySql('t', 'account."baseCurrency"')}${transactionIds ? ' AND t."id" = ANY($3::uuid[])' : ''}`,
		transactionIds ? [bankAccountId, ownerId, transactionIds] : [bankAccountId, ownerId],
	);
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
		await manager.query(
			`UPDATE "bank_transactions" AS t
			SET "amountInBaseCurrency" = NULL, "baseAmountMethod" = NULL, "baseAmountRateDate" = NULL
			FROM (VALUES ${values.sql}) AS previous(${columns.join(', ')}), "bank_accounts" bank_account
			INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE t."bankAccountId" = $${values.parameters.length + 1}
				AND bank_account."id" = t."bankAccountId" AND connection."accountId" = $${values.parameters.length + 2}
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
	await manager.query(
		`UPDATE "bank_transactions" t
		SET "amountInBaseCurrency" = CASE WHEN ${inReportingCurrencySql('t', '$2')} THEN ${sameCurrencyAmountSql('t')} END,
			"baseAmountMethod" = CASE WHEN ${inReportingCurrencySql('t', '$2')} THEN 'SAME' END,
			"baseAmountRateDate" = NULL,
			"updatedAt" = CURRENT_TIMESTAMP
		FROM "bank_accounts" bank_account
		INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		WHERE t."bankAccountId" = bank_account."id" AND connection."accountId" = $1
			AND (t."baseAmountMethod" IS NOT NULL OR ${inReportingCurrencySql('t', '$2')})`,
		[ownerId, currency],
	);
	const [{toConvert}] = await manager.query<Array<{toConvert: boolean}>>(
		`SELECT EXISTS (
			SELECT 1 FROM "bank_transactions" t
			INNER JOIN "bank_accounts" bank_account ON bank_account."id" = t."bankAccountId"
			INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE connection."accountId" = $1 AND ${PENDING_SQL}
		) AS "toConvert"`,
		[ownerId],
	);
	return toConvert;
}

export const CONVERSION_RATE_DATE_SQL = `COALESCE(t."transactionDate", t."bookingDate")`;

const rateLateral = (alias: string, currency: string) => `
	LEFT JOIN LATERAL (
		SELECT rate."rateToEur", rate."rateDate"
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

const correctableSql = (base: string) => `(
	t."baseAmountMethod" = 'ECB' AND EXISTS (
		SELECT 1 FROM "bank_transaction_fx_rates" newer
		WHERE newer."currency" IN (t."currency", ${base})
			AND newer."rateDate" > t."baseAmountRateDate"
			AND newer."rateDate" <= ${CONVERSION_RATE_DATE_SQL}
	)
)`;
const TO_CONVERT_SQL = (base: string) => `(${PENDING_SQL} OR ${correctableSql(base)})`;
const unresolvedSql = (base: string) => `(
	t."baseAmountMethod" = 'ECB'
	AND t."baseAmountRateDate" < ${CONVERSION_RATE_DATE_SQL} - CASE EXTRACT(ISODOW FROM ${CONVERSION_RATE_DATE_SQL}) WHEN 6 THEN 1 WHEN 7 THEN 2 ELSE 0 END
	AND EXISTS (
		SELECT 1 FROM (VALUES (t."currency"), (${base})) needed("currency")
		WHERE needed."currency" <> 'EUR' AND NOT EXISTS (
			SELECT 1 FROM "bank_transaction_fx_rates" later
			WHERE later."currency" = needed."currency" AND later."rateDate" > ${CONVERSION_RATE_DATE_SQL}
		)
	)
)`;

export const needsConversionRatesSql = (base: string) => `(${TO_CONVERT_SQL(base)} OR ${unresolvedSql(base)})`;

// docs/reporting-currency.md, "Reporting currency": `businessDate` must match `toWeekday`.
const CONVERT_OWNER_SQL = `
	WITH candidate AS (
		SELECT
			t."id",
			t."amount",
			t."currency",
			t."instructedCurrency",
			t."instructedAmount",
			${CONVERSION_RATE_DATE_SQL} AS "rateDate",
			${CONVERSION_RATE_DATE_SQL} - CASE EXTRACT(ISODOW FROM ${CONVERSION_RATE_DATE_SQL}) WHEN 6 THEN 1 WHEN 7 THEN 2 ELSE 0 END
				AS "businessDate",
			${conversionInputsSql('t')} AS "inputs"
		FROM "bank_transactions" t
		INNER JOIN "bank_accounts" bank_account ON bank_account."id" = t."bankAccountId"
		INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		WHERE connection."accountId" = $1 AND ${TO_CONVERT_SQL('$2')}
	),
	priced AS (
		SELECT
			candidate.*,
			${ecbRateSql('candidate."currency"', 'source."rateToEur"')} AS "sourceRate",
			${ecbRateSql('$2', 'base."rateToEur"')} AS "baseRate",
			LEAST(source."rateDate", base."rateDate") AS "usedRateDate"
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
				WHEN priced."sourceRate" > 0 AND priced."baseRate" > 0 THEN 'ECB'
			END AS "baseAmountMethod"
		FROM priced
	),
	converted AS (
		SELECT
			method."id",
			method."inputs",
			method."baseAmountMethod",
			CASE method."baseAmountMethod"
				WHEN 'SAME' THEN ${sameCurrencyAmountSql('method')}
				WHEN 'INSTRUCTED' THEN ROUND(SIGN(method."amount") * ABS(method."instructedAmount"), 2)
				WHEN 'ECB' THEN ${convertEcbAmountSql('method."amount"', 'method."sourceRate"', 'method."baseRate"')}
			END AS "amountInBaseCurrency",
			CASE WHEN method."baseAmountMethod" = 'ECB' THEN method."usedRateDate" END AS "baseAmountRateDate"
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
	const [result] = await manager.query<Array<{count: number}>>(CONVERT_OWNER_SQL, [
		ownerId,
		reportingCurrency,
		FX_RATE_MAX_AGE_DAYS,
	]);
	return result.count;
}
