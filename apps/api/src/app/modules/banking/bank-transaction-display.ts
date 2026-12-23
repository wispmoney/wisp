import {extractCardMerchantName} from './bank-text/abn-amro';
import {extractProcessorCollectedBusinessName, extractStructuredCounterpartyName} from './bank-text/dutch-sepa';
import {normalizeBankTransactionText} from './banking.utils';

export function getBankTransactionDisplayDescription({
	description,
	counterpartyName,
}: {
	description?: string | null;
	counterpartyName?: string | null;
}): string {
	const normalizedDescription = normalizeBankTransactionText(description);
	const normalizedCounterpartyName = normalizeBankTransactionText(counterpartyName);

	if (!normalizedDescription) return normalizedCounterpartyName || 'Transaction';

	const collectedBusinessName = extractProcessorCollectedBusinessName({
		description: normalizedDescription,
		counterpartyName: normalizedCounterpartyName,
	});
	if (collectedBusinessName) return collectedBusinessName;

	const structuredCounterpartyName = extractStructuredCounterpartyName(normalizedDescription);
	if (structuredCounterpartyName) return normalizedCounterpartyName || structuredCounterpartyName;

	const cardMerchantName = extractCardMerchantName(normalizedDescription);
	if (cardMerchantName) return cardMerchantName;

	if (normalizedCounterpartyName && normalizedDescription.length > 80) {
		return normalizedCounterpartyName;
	}

	return normalizedDescription;
}
