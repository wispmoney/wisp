import type {Message} from '@anthropic-ai/sdk/resources/messages';
import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {AiCallKind} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {AiUsageRecord} from './ai-usage-record.entity';
import {claudeCallCost} from './claude-prices';

/** Who a model call was for and why; `searches` counts the merchant lookups whose results the request carried. */
export type AiUsageCall = {accountId: string; kind: AiCallKind; searches?: number};

@Injectable()
export class AiUsageRecorder {
	private readonly logger = new Logger(AiUsageRecorder.name);

	constructor(
		@InjectRepository(AiUsageRecord)
		private readonly records: Repository<AiUsageRecord>,
	) {}

	/**
	 * Records one billed reply. Never throws: the call has already been paid for, and failing its result over the
	 * record would only send it again.
	 */
	async record(call: AiUsageCall, model: string, usage: Message['usage']): Promise<void> {
		const costUsd = claudeCallCost(model, usage);
		if (costUsd === null) this.logger.warn(`No list price for model ${model}; its usage is recorded without cost.`);
		try {
			await this.records.insert({
				accountId: call.accountId,
				kind: call.kind,
				model,
				inputTokens: usage.input_tokens,
				cacheReadTokens: usage.cache_read_input_tokens ?? 0,
				cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
				outputTokens: usage.output_tokens,
				searches: (call.searches ?? 0) + (usage.server_tool_use?.web_search_requests ?? 0),
				costUsd,
			});
		} catch (error) {
			this.logger.warn(`AI usage record failed: ${error instanceof Error ? error.name : 'unknown error'}`);
		}
	}
}
