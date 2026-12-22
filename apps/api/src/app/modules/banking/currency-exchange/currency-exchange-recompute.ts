import type {EntityManager} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';

import {bankGroupOf} from '../bank-group';
import {
	BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
	BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES,
	BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
	detectCurrencyExchangeMarker,
} from '../bank-transaction-financial-event';
import {BankTransaction} from '../bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, buildPostgresValuesList, chunkArray, sortInLockOrder} from '../banking.utils';
import {categoryResetValues} from '../categorization/category-fields';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {createOwnerScopedQuery} from '../transactions/bank-transaction-filters';
import {
	CurrencyExchangeCandidate,
	CurrencyExchangeLeg,
	confirmCurrencyExchanges,
	pairCurrencyExchanges,
} from './currency-exchange-pairing';

type LegRow = {
	id: string;
	connectionId: string;
	provider: string;
	bankIdentity: string | null;
	bankAccountId: string;
	date: string | null;
	indicator: string | null;
	amount: string;
	currency: string;
	accountCurrency: string | null;
	description: string | null;
	bankTransactionCode: string | null;
	bankTransactionSubCode: string | null;
	bankTransactionDescription: string | null;
	baseAmount: string | null;
	financialEventType: string | null;
	financialEventRuleVersion: string | null;
	currencyExchangeCounterpartId: string | null;
};

export type CurrencyExchangeRecomputeResult = {
	transactionsChanged: number;
	reclassifiedIds: string[];
	requeuedIds: string[];
};

const CURRENCY_EXCHANGE = BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE;

export async function recomputeCurrencyExchanges(
	manager: EntityManager,
	ownerId: string,
	{bankIdentityColumnExists = true}: {bankIdentityColumnExists?: boolean} = {},
): Promise<CurrencyExchangeRecomputeResult> {
	await rawQuery(manager, `SELECT pg_advisory_xact_lock(hashtext('currency-exchange:' || $1))`, [ownerId]);

	const rows = await createOwnerScopedQuery(manager.getRepository(BankTransaction), ownerId)
		.select(
			`"transaction"."id", "bankAccount"."bankConnectionId" AS "connectionId", connection."provider",
			${bankIdentityColumnExists ? '"bankAccount"."bankIdentity"' : 'NULL::varchar AS "bankIdentity"'}, "transaction"."bankAccountId",
			to_char(COALESCE("transaction"."bookingDate", "transaction"."transactionDate"), 'YYYY-MM-DD') AS "date",
			"transaction"."creditDebitIndicator" AS "indicator", "transaction"."amount"::text AS "amount",
			"transaction"."currency", "bankAccount"."currency" AS "accountCurrency", "transaction"."description",
			"transaction"."bankTransactionCode", "transaction"."bankTransactionSubCode", "transaction"."bankTransactionDescription",
			"transaction"."amountInBaseCurrency"::text AS "baseAmount", "transaction"."financialEventType",
			"transaction"."financialEventRuleVersion", "transaction"."currencyExchangeCounterpartId"`,
		)
		.andWhere(
			`("transaction"."financialEventType" IS NOT NULL
				OR "transaction"."currencyExchangeCounterpartId" IS NOT NULL
				OR "transaction"."description" ~* 'exchange'
				OR concat_ws(' ', "transaction"."bankTransactionCode", "transaction"."bankTransactionSubCode",
					"transaction"."bankTransactionDescription") ~* 'spot|exchange')`,
		)
		.getRawMany<LegRow>();
	sortInLockOrder(rows);

	const candidates = rows.flatMap((row): Array<CurrencyExchangeCandidate & LegRow> => {
		const marker = detectCurrencyExchangeMarker({
			accountCurrency: row.accountCurrency,
			transactionCurrency: row.currency,
			creditDebitIndicator: row.indicator,
			description: row.description,
			bankTransactionCode: row.bankTransactionCode,
			bankTransactionSubCode: row.bankTransactionSubCode,
			bankTransactionDescription: row.bankTransactionDescription,
		});
		return marker ? [{...row, exchangeGroup: bankGroupOf(row), ...marker}] : [];
	});
	const confirmed = confirmCurrencyExchanges(candidates);
	const pairs = pairCurrencyExchanges(
		candidates.flatMap((candidate): CurrencyExchangeLeg[] =>
			confirmed.has(candidate.id) ? [{...candidate, targetCurrency: confirmed.get(candidate.id) ?? null}] : [],
		),
	);

	const becameExchange: string[] = [];
	const leftExchange: string[] = [];
	const classificationChanges = rows.flatMap(({id, financialEventType, financialEventRuleVersion}) => {
		const isExchange = confirmed.has(id);
		const wasExchange = financialEventType === CURRENCY_EXCHANGE;
		if (isExchange && !wasExchange) becameExchange.push(id);
		if (!isExchange && wasExchange) leftExchange.push(id);
		const unchanged = isExchange
			? wasExchange && financialEventRuleVersion === BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION
			: financialEventType === null;
		return unchanged ? [] : [{id, isExchange}];
	});
	const counterpartChanges = rows.flatMap(({id, currencyExchangeCounterpartId}) => {
		const counterpartId = pairs.get(id) ?? null;
		return counterpartId === currencyExchangeCounterpartId ? [] : [{id, counterpartId}];
	});

	for (const batch of chunkArray(classificationChanges, BATCH_WRITE_CHUNK_SIZE)) {
		const values = buildPostgresValuesList(
			batch.map(({id, isExchange}) =>
				isExchange
					? [
							id,
							CURRENCY_EXCHANGE,
							BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES.RULE,
							BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
						]
					: [id, null, null, null],
			),
			['uuid', 'varchar', 'varchar', 'varchar'],
		);
		await rawQuery(
			manager,
			`UPDATE "bank_transactions" AS transaction
			SET "financialEventType" = change."type", "financialEventSource" = change."source",
				"financialEventRuleVersion" = change."ruleVersion"
			FROM (VALUES ${values.sql}) AS change("id", "type", "source", "ruleVersion")
			WHERE transaction."id" = change."id"`,
			values.parameters,
		);
	}
	for (const batch of chunkArray(counterpartChanges, BATCH_WRITE_CHUNK_SIZE)) {
		const values = buildPostgresValuesList(
			batch.map(({id, counterpartId}) => [id, counterpartId]),
			['uuid', 'uuid'],
		);
		await rawQuery(
			manager,
			`UPDATE "bank_transactions" AS transaction
			SET "currencyExchangeCounterpartId" = change."counterpartId"
			FROM (VALUES ${values.sql}) AS change("id", "counterpartId")
			WHERE transaction."id" = change."id"`,
			values.parameters,
		);
	}

	// apps/api/docs/derived-data-writes.md, "Writes": every guard stays on the target row, so PostgreSQL re-checks it after a concurrent write.
	const resetOwnedRows = (status: Parameters<typeof categoryResetValues>[0], ids: string[]) =>
		manager
			.createQueryBuilder()
			.update(BankTransaction)
			.set({...KEEP_UPDATED_AT, ...categoryResetValues(status)})
			.where('"id" = ANY(:ids::uuid[])', {ids})
			.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
			.andWhere(`"categorySource" IS DISTINCT FROM 'MANUAL'`);
	for (const ids of chunkArray(becameExchange, BATCH_WRITE_CHUNK_SIZE)) {
		await resetOwnedRows('NOT_APPLICABLE', ids)
			.andWhere('"financialEventType" = :exchange', {exchange: CURRENCY_EXCHANGE})
			.execute();
	}
	const requeuedIds: string[] = [];
	for (const ids of chunkArray(leftExchange, BATCH_WRITE_CHUNK_SIZE)) {
		const updated = await resetOwnedRows('PENDING', ids)
			.andWhere('"financialEventType" IS NULL')
			.andWhere(`"categoryStatus" = 'NOT_APPLICABLE'`)
			.returning('"id"')
			.execute();
		requeuedIds.push(...(updated.raw as Array<Pick<BankTransaction, 'id'>>).map(({id}) => id));
	}

	const changedIds = new Set([...classificationChanges, ...counterpartChanges].map(({id}) => id));
	return {
		transactionsChanged: changedIds.size,
		reclassifiedIds: [...becameExchange, ...leftExchange],
		requeuedIds,
	};
}
