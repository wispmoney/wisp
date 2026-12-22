import type {BankTransactionCategory} from '@wisp/contracts';

import type {BankTransactionDirection} from '../bank-transaction-direction';

export type {
	BankTransactionCategorizationInput,
	CounterpartyHistoryEntry,
	PreviousManualCategory,
	RelatedMerchant,
	SameAmountPayment,
} from './bank-transaction-categorization-input.schema';

export const CLAIMABLE_CATEGORIZATION_STATUSES = ['PENDING', 'FAILED', 'SKIPPED'] as const;

export function isManualCategorySource(source: string | null | undefined): boolean {
	return source === 'MANUAL';
}

export const BANK_TRANSACTION_CATEGORIZATION_SEARCH_EVIDENCE_TYPES = [
	'PURCHASE_CONTEXT',
	'MERCHANT_IDENTITY_ONLY',
	'MCC',
	'INSUFFICIENT',
	'CONFLICTING',
] as const;
type BankTransactionCategorizationSearchEvidenceType =
	(typeof BANK_TRANSACTION_CATEGORIZATION_SEARCH_EVIDENCE_TYPES)[number];

export type BankTransactionCategorizationSearchTrace = {
	queries: string[];
	sourceDomains: string[];
	evidenceType: BankTransactionCategorizationSearchEvidenceType;
};

export type BankTransactionCategorizationResult = {
	correlationId: string;
	category: BankTransactionCategory;
	confidence: number;
	provider: string;
	model: string;
	searchTrace?: BankTransactionCategorizationSearchTrace;
	suggestions?: BankTransactionCategory[];
};

export const MERCHANT_KINDS = ['BUSINESS', 'PERSON', 'PAYMENT_SERVICE', 'UNCLEAR'] as const;
export type MerchantKind = (typeof MERCHANT_KINDS)[number];

export type MerchantIdentificationInput = {
	correlationId: string;
	name: string;
	location: string | null;
	transactionType: string;
	direction: BankTransactionDirection;
	searchSourceDomains: readonly string[];
};

export type MerchantIdentification = {
	correlationId: string;
	kind: MerchantKind;
	brand: string | null;
	company: string | null;
	domain: string | null;
	domainConfident: boolean;
};

export const MERCHANT_SITE_VERDICTS = ['SAME', 'DIFFERENT', 'UNCLEAR'] as const;
export type MerchantSiteVerdict = (typeof MERCHANT_SITE_VERDICTS)[number];

export type MerchantSiteCheckInput = {
	correlationId: string;
	name: string;
	brand: string;
	domain: string;
	place: string | null;
	site: {names: readonly string[]; description: string | null; language: string | null};
};

export type MerchantSiteCheck = {correlationId: string; verdict: MerchantSiteVerdict};
