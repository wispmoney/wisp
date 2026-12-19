import type {
	BankTransactionCashFlowTreatment,
	BankTransactionDirection,
	BankTransactionFinancialEventSource,
	BankTransactionFinancialEventType,
} from '@wisp/contracts';

import {type CreditDebitIndicator, isCreditDebitIndicator} from './bank-transaction-direction';
import {normalizeBankTransactionText} from './bank-transaction-display';
import {normalizeCurrency} from './services/bank-transaction-amount-conversion.utils';

export type {BankTransactionFinancialEventSource, BankTransactionFinancialEventType};

export const BANK_TRANSACTION_FINANCIAL_EVENT_TYPES = {
	CURRENCY_EXCHANGE: 'CURRENCY_EXCHANGE',
} as const satisfies {[T in BankTransactionFinancialEventType]: T};

export const BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES = {
	RULE: 'RULE',
} as const satisfies {[S in BankTransactionFinancialEventSource]: S};

export const BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION = 'currency-exchange-v3';

export const BANK_TRANSACTION_CASH_FLOW_TREATMENTS = {
	INCOME: 'INCOME',
	EXPENSE: 'EXPENSE',
	INTERNAL: 'INTERNAL',
} as const satisfies {[T in BankTransactionCashFlowTreatment]: T};

export type CurrencyExchangeMarkerInput = {
	accountCurrency: string | null | undefined;
	transactionCurrency: string | null | undefined;
	creditDebitIndicator: string | null | undefined;
	description: string | null | undefined;
	bankTransactionCode: string | null | undefined;
	bankTransactionSubCode: string | null | undefined;
	// Enable Banking: some banks send their transaction code's label here instead of a code.
	bankTransactionDescription: string | null | undefined;
};

export type CurrencyExchangeMarker = {
	indicator: CreditDebitIndicator;
	currency: string;
	targetCurrency: string | null;
};

const EXCHANGE_TO_PHRASE = /^Exchanged? to ([A-Z]{3})$/i;
const EXCHANGE_WORD = /^exchange$/i;

// ISO 20022: domain and family of a foreign exchange spot, two currencies exchanged for cash delivery.
const FOREIGN_EXCHANGE_DOMAIN = 'FORX';
const FOREIGN_EXCHANGE_SPOT_FAMILY = 'SPOT';

function parseCurrencyExchangeTarget(description: string | null | undefined): string | null {
	const normalized = normalizeBankTransactionText(description);
	return normalized ? (EXCHANGE_TO_PHRASE.exec(normalized)?.[1].toUpperCase() ?? null) : null;
}

// Enable Banking: sends the ISO 20022 family as the code, without its domain.
export function detectCurrencyExchangeMarker(input: CurrencyExchangeMarkerInput): CurrencyExchangeMarker | null {
	const accountCurrency = normalizeCurrency(input.accountCurrency);
	const currency = normalizeCurrency(input.transactionCurrency);
	if (!currency || accountCurrency !== currency) return null;
	const indicator = input.creditDebitIndicator?.trim().toUpperCase();
	if (!isCreditDebitIndicator(indicator)) return null;

	const texts = [input.description, input.bankTransactionDescription];
	const targets = new Set(texts.flatMap((text) => parseCurrencyExchangeTarget(text) ?? []));
	if (targets.size > 1) return null;
	const [targetCurrency] = targets;
	if (targetCurrency) {
		const consistent = indicator === 'DBIT' ? targetCurrency !== currency : targetCurrency === currency;
		return consistent ? {indicator, currency, targetCurrency} : null;
	}
	const hasMarker =
		texts.some(isExchangeWord) ||
		[input.bankTransactionCode, input.bankTransactionSubCode].some(isExchangeWord) ||
		hasForeignExchangeSpotCode(input.bankTransactionCode, input.bankTransactionSubCode);
	if (!hasMarker) return null;
	return {indicator, currency, targetCurrency: indicator === 'CRDT' ? currency : null};
}

function isExchangeWord(value: string | null | undefined): boolean {
	return EXCHANGE_WORD.test(normalizeBankTransactionText(value) ?? '');
}

function hasForeignExchangeSpotCode(code: string | null | undefined, subCode: string | null | undefined): boolean {
	const segments = [code, subCode].flatMap((value) =>
		(value ?? '')
			.trim()
			.toUpperCase()
			.split(/[\s\-/.]+/)
			.filter(Boolean),
	);
	const family = segments[0] === FOREIGN_EXCHANGE_DOMAIN ? segments[1] : segments[0];
	return family === FOREIGN_EXCHANGE_SPOT_FAMILY;
}

export function getBankTransactionCashFlowTreatment(
	financialEventType: string | null | undefined,
	direction: BankTransactionDirection,
	ownTransferEvidence?: string | null,
): BankTransactionCashFlowTreatment {
	if (financialEventType === BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE || ownTransferEvidence) {
		return BANK_TRANSACTION_CASH_FLOW_TREATMENTS.INTERNAL;
	}
	return direction;
}
