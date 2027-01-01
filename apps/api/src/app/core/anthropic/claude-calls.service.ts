import Anthropic from '@anthropic-ai/sdk';
import type {Message, MessageCreateParamsNonStreaming} from '@anthropic-ai/sdk/resources/messages';
import {Injectable, Logger, Optional} from '@nestjs/common';

import {ConfigurationService} from '@core/config/config.service';
import {DemoLocks} from '@core/demo/demo-locks';

import {type AiUsageCall, AiUsageRecorder} from './ai-usage-recorder.service';
import {formatClaudeUsage} from './claude-usage';

export type ClaudeCall = {kind: string; items: number; timeoutMs: number; usage: AiUsageCall};
type ClaudeClient = Pick<Anthropic, 'messages'>;

@Injectable()
export class ClaudeCalls {
	private readonly logger = new Logger(ClaudeCalls.name);

	constructor(
		private readonly configurationService: ConfigurationService,
		private readonly usage: AiUsageRecorder,
		private readonly demoLocks: DemoLocks,
		@Optional() private client?: ClaudeClient,
	) {}

	isConfigured(): boolean {
		return Boolean(this.configurationService.get('ANTHROPIC_API_KEY'));
	}

	async create(
		{kind, items, timeoutMs, usage}: ClaudeCall,
		request: MessageCreateParamsNonStreaming,
	): Promise<Message> {
		await this.demoLocks.ensureRealAccount(usage.accountId);
		this.client ??= new Anthropic({
			apiKey: this.configurationService.get('ANTHROPIC_API_KEY'),
			// Anthropic: `ANTHROPIC_LOG=debug` would print raw upstream bodies.
			logLevel: 'off',
		});
		const startedAt = Date.now();
		const response = await this.client.messages.create(request, {timeout: timeoutMs, maxRetries: 0});
		this.logger.log(formatClaudeUsage({kind, items}, request, response, Date.now() - startedAt));
		await this.usage.record(usage, request.model, response.usage);
		return response;
	}
}
