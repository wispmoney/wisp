import {createHash} from 'node:crypto';

import {extractCardMerchantName} from '../bank-text/abn-amro';
import {extractStructuredCounterpartyName, parseSepaDescriptionIban} from '../bank-text/dutch-sepa';
import {normalizeIban} from '../bank-text/iban';
import {BANK_TRANSACTION_DIRECTIONS, type BankTransactionDirection} from '../bank-transaction-direction';
import {BANK_TRANSACTION_TYPES} from '../bank-transaction-type';
import type {MerchantKind} from '../categorization/bank-transaction-categorization.types';
import {
	endsWithLegalForm,
	getBankTransactionMerchantKey,
	isTransferDescriptionMerchantKey,
	parseMerchantKey,
} from '../categorization/bank-transaction-merchant-key';
import {type RecurringCandidate, foldName, isPersonTransferCategory} from './recurring-series-detection';

export type RecurringEvidence = RecurringCandidate & {
	description: string | null;
	counterpartyName: string | null;
	counterpartyIban?: string | null;
	transactionType: string | null;
	merchantKind?: MerchantKind | null;
};

type PayeeNode = {
	key: string;
	merchantKey: string;
	direction: BankTransactionDirection;
	currency: string;
	categories: Set<string | null>;
	accounts: Set<string>;
	names: Set<string>;
	companies: Map<string, boolean>;
	identifiedPerson: boolean;
	transferPerson: boolean;
};

// apps/api/docs/recurring-detection.md, "When two names are one merchant": only the bank's own evidence links two
// names.
export function inferRecurringIdentities(rows: readonly RecurringEvidence[]): RecurringCandidate[] {
	const nodes = new Map<string, PayeeNode>();
	for (const row of rows) {
		const key = nodeKey(row);
		const direction = parseMerchantKey(row.merchantKey).direction;
		let node = nodes.get(key);
		if (!node) {
			node = {
				key,
				merchantKey: row.merchantKey,
				direction,
				currency: row.currency,
				categories: new Set(),
				accounts: new Set(),
				names: new Set(),
				companies: new Map(),
				identifiedPerson: false,
				transferPerson: false,
			};
			nodes.set(key, node);
		}
		node.categories.add(row.category);
		node.accounts.add(row.bankAccountId);
		if (row.merchantKind === 'PERSON') node.identifiedPerson = true;
		if (isTransferDescriptionMerchantKey(row)) node.transferPerson = true;
		for (const name of declaredNames(row, direction)) {
			const normalized = normalizedPayeeName(name, direction);
			if (normalized) node.names.add(normalized);
		}
		const company = structuredCompany(row, direction);
		if (company) node.companies.set(company.token, (node.companies.get(company.token) ?? false) || company.legal);
	}

	const parent = new Map([...nodes.keys()].map((key) => [key, key]));
	const find = (key: string): string => {
		while (parent.get(key) !== key) {
			parent.set(key, parent.get(parent.get(key)!)!);
			key = parent.get(key)!;
		}
		return key;
	};
	const connect = (a: PayeeNode, b: PayeeNode) => {
		if (a.currency !== b.currency || a.direction !== b.direction) return;
		if (joinsIdentifiedPersonToNonPerson(a, b)) return;
		const [purpose] = a.categories;
		if (a.categories.size !== 1 || b.categories.size !== 1 || purpose === null || !b.categories.has(purpose))
			return;
		const left = find(a.key);
		const right = find(b.key);
		if (left !== right) parent.set(right, left);
	};
	const byName = new Map<string, PayeeNode[]>();
	const byCompany = new Map<string, {node: PayeeNode; legal: boolean}[]>();
	for (const node of nodes.values()) {
		for (const name of node.names) {
			const prior = byName.get(name) ?? [];
			for (const other of prior) connect(other, node);
			prior.push(node);
			byName.set(name, prior);
		}
		for (const [token, legal] of node.companies) {
			const prior = byCompany.get(token) ?? [];
			for (const other of prior) if (legal || other.legal) connect(other.node, node);
			prior.push({node, legal});
			byCompany.set(token, prior);
		}
	}

	const components = new Map<string, PayeeNode[]>();
	for (const node of nodes.values()) {
		const root = find(node.key);
		const members = components.get(root) ?? [];
		members.push(node);
		components.set(root, members);
	}
	const identities = new Map<string, string>();
	const people = new Set<string>();
	for (const members of components.values()) {
		const identity = componentIdentity(members);
		if (identity) for (const node of members) identities.set(node.key, identity);
		if (members.some(isPerson)) for (const {key} of members) people.add(key);
	}
	return rows.map(
		({
			description,
			counterpartyName: _counterparty,
			counterpartyIban,
			transactionType: _type,
			merchantKind: _kind,
			...row
		}) => {
			const recurringPayeeKey = identities.get(nodeKey(row));
			const recipientIbans = [
				...new Set(
					[normalizeIban(counterpartyIban), parseSepaDescriptionIban(description)].filter(
						(iban): iban is string => iban !== null,
					),
				),
			];
			return {
				...row,
				...(recipientIbans.length > 0 ? {recipientIbans} : {}),
				...(recurringPayeeKey ? {recurringPayeeKey} : {}),
				...(people.has(nodeKey(row)) ? {personTransfer: true} : {}),
			};
		},
	);
}

function isPerson({identifiedPerson, transferPerson}: PayeeNode): boolean {
	return identifiedPerson || transferPerson;
}

function joinsIdentifiedPersonToNonPerson(a: PayeeNode, b: PayeeNode): boolean {
	return (a.identifiedPerson && !isPerson(b)) || (b.identifiedPerson && !isPerson(a));
}

function componentIdentity(members: readonly PayeeNode[]): string | undefined {
	if (members.length > 1) {
		const memberKeys = members.map(({key}) => key).sort();
		return `${members[0].direction}:automatic-recurring:${createHash('sha256').update(memberKeys.join('\u0000')).digest('hex')}`;
	}
	return members[0].accounts.size > 1 ? members[0].merchantKey : undefined;
}

function nodeKey({merchantKey, currency}: Pick<RecurringCandidate, 'merchantKey' | 'currency'>): string {
	return `${merchantKey}\u0000${currency}`;
}

function declaredNames(
	{description, counterpartyName, transactionType}: RecurringEvidence,
	direction: BankTransactionDirection,
): string[] {
	const text = description?.trim() ?? '';
	const printedCardMerchant = extractCardMerchantName(text);
	if (printedCardMerchant) return [printedCardMerchant];
	const names = [counterpartyName, extractStructuredCounterpartyName(text)].filter((name) => name !== null);
	if (names.length === 0 && transactionType === BANK_TRANSACTION_TYPES.TRANSFER) {
		const pattern =
			direction === BANK_TRANSACTION_DIRECTIONS.EXPENSE
				? /^(?:transfer to|to)\s+(.+)$/i
				: /^(?:transfer from|from)\s+(.+)$/i;
		const match = pattern.exec(text);
		if (match) names.push(match[1]);
	}
	return names;
}

function structuredCompany(
	row: RecurringEvidence,
	direction: BankTransactionDirection,
): {token: string; legal: boolean} | null {
	if (!row.counterpartyName || isPersonTransferCategory(row)) return null;
	const description = row.description?.trim() ?? '';
	if (!extractStructuredCounterpartyName(description) || !parseSepaDescriptionIban(description)) return null;
	if (!normalizedPayeeName(row.counterpartyName, direction)) return null;
	return {token: compact(row.counterpartyName), legal: endsWithLegalForm(row.counterpartyName.trim())};
}

export function normalizedPayeeName(name: string, direction: BankTransactionDirection): string | null {
	const key = getBankTransactionMerchantKey({
		counterpartyName: name,
		creditDebitIndicator: direction === BANK_TRANSACTION_DIRECTIONS.EXPENSE ? 'DBIT' : 'CRDT',
	});
	return key ? foldName(parseMerchantKey(key).name) : null;
}

function compact(value: string): string {
	return foldName(value).replace(/[^\p{L}\p{N}]/gu, '');
}
