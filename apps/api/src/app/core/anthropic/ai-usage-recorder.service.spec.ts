import type {Message} from '@anthropic-ai/sdk/resources/messages';
import type {Repository} from 'typeorm';

import type {AiUsageRecord} from './ai-usage-record.entity';
import {AiUsageRecorder} from './ai-usage-recorder.service';

const usage = {input_tokens: 100, output_tokens: 20} as Message['usage'];

describe('AiUsageRecorder', () => {
	it('resolves when the usage record cannot be written', async () => {
		const failingRecords = {
			insert: () => Promise.reject(new Error('database unavailable')),
		} as unknown as Repository<AiUsageRecord>;
		const recorder = new AiUsageRecorder(failingRecords);

		await expect(
			recorder.record({accountId: 'account-1', kind: 'CATEGORIZE'}, 'claude-haiku-5-5', usage),
		).resolves.toBeUndefined();
	});
});
