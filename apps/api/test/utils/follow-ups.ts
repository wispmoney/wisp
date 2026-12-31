import type {
	BankTransactionBulkCategoryPreview,
	BankTransactionBulkCategoryPreviewRequest,
	BankTransactionCategory,
	BankTransactionCategoryFollowUp,
} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

export const followUps = (
	category: BankTransactionCategory | null,
	...transactionIds: string[]
): BankTransactionCategoryFollowUp[] => transactionIds.map((transactionId) => ({transactionId, category}));

export async function previewedBulkFollowUps(
	agent: TestAgent,
	request: BankTransactionBulkCategoryPreviewRequest,
): Promise<BankTransactionCategoryFollowUp[]> {
	const {body} = await agent.post('/bank-transactions/bulk-category/preview').send(request).expect(200);
	return (body as BankTransactionBulkCategoryPreview).transactions.map(({id, appliedCategory}) => ({
		transactionId: id,
		category: appliedCategory,
	}));
}
