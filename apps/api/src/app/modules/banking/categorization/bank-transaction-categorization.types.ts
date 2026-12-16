import type {BankTransactionCategory} from '@wisp/contracts';

import type {BankTransactionDirection} from '../bank-transaction-direction';

export type {
	BankTransactionCategorizationInput,
	CounterpartyHistoryEntry,
	OwnerBank,
	PreviousManualCategory,
	RelatedMerchant,
	SameAmountPayment,
} from './bank-transaction-categorization-input.schema';

export const CLAIMABLE_CATEGORIZATION_STATUSES = ['PENDING', 'FAILED', 'SKIPPED'] as const;

/** Manual categories belong to the owner: nothing automatic may overwrite them. */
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
export type BankTransactionCategorizationSearchEvidenceType =
	(typeof BANK_TRANSACTION_CATEGORIZATION_SEARCH_EVIDENCE_TYPES)[number];

/** Set on a result only when the call ran its web search. */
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
	/** For a row left in review: the categories it most likely belongs to, most likely first. */
	suggestions?: BankTransactionCategory[];
};

export const MERCHANT_KINDS = ['BUSINESS', 'PERSON', 'PAYMENT_SERVICE', 'UNCLEAR'] as const;
export type MerchantKind = (typeof MERCHANT_KINDS)[number];

/** One merchant to identify: the statement name without card or reference details, never amounts or dates. */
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
	/** Set for a business or a payment service. */
	brand: string | null;
	/** Set for a business: the business that sells the brand, often the brand itself. */
	company: string | null;
	/** A well-formed lowercase hostname without `www.`, set with a brand; not yet confirmed by its site. */
	domain: string | null;
	domainConfident: boolean;
};
