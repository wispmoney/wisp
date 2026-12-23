import Anthropic from '@anthropic-ai/sdk';
import type {MessageCreateParamsNonStreaming} from '@anthropic-ai/sdk/resources/messages';
import {Injectable, Logger, Optional} from '@nestjs/common';

import {AiUsageRecorder} from '@core/anthropic/ai-usage-recorder.service';
import {formatClaudeUsage} from '@core/anthropic/claude-usage';
import {ConfigurationService} from '@core/config/config.service';
import {safeErrorName} from '@core/errors/safe-error-name';

import {
	LAYOUT_ANSWER_JSON_SCHEMA,
	LAYOUT_MAPPER_INSTRUCTIONS,
	LayoutAnswer,
	LayoutMapperInput,
	layoutAnswerSchema,
} from './layout-mapper.contract';

export const LAYOUT_MAPPER_TIMEOUT_MS = 30_000;
const MAX_TOKENS = 4096;

export class LayoutMapperError extends Error {
	constructor(readonly reason: 'unavailable' | 'invalid') {
		super(`Layout mapper ${reason}.`);
		this.name = 'LayoutMapperError';
	}
}

type ClaudeClient = Pick<Anthropic, 'messages'>;

@Injectable()
export class LayoutMapper {
	private readonly logger = new Logger(LayoutMapper.name);
	private client?: ClaudeClient;
	private readonly apiKey?: string;
	private readonly model: string;

	constructor(
		configurationService: ConfigurationService,
		private readonly usage: AiUsageRecorder,
		@Optional() client?: ClaudeClient,
	) {
		this.apiKey = configurationService.get('ANTHROPIC_API_KEY');
		this.model = configurationService.get('FILE_IMPORT_MAPPER_MODEL');
		this.client = client;
	}

	async mapLayout(input: LayoutMapperInput, accountId: string): Promise<LayoutAnswer> {
		if (!this.apiKey) throw new LayoutMapperError('unavailable');
		const client =
			this.client ??
			(this.client = new Anthropic({
				apiKey: this.apiKey,
				// Anthropic: `ANTHROPIC_LOG=debug` would print raw upstream bodies.
				logLevel: 'off',
			}));
		const request: MessageCreateParamsNonStreaming = {
			model: this.model,
			max_tokens: MAX_TOKENS,
			system: LAYOUT_MAPPER_INSTRUCTIONS,
			messages: [{role: 'user', content: JSON.stringify(input)}],
			output_config: {
				effort: 'low',
				format: {type: 'json_schema', schema: LAYOUT_ANSWER_JSON_SCHEMA},
			},
		};
		let message: Anthropic.Message;
		const startedAt = Date.now();
		try {
			message = await client.messages.create(request, {timeout: LAYOUT_MAPPER_TIMEOUT_MS, maxRetries: 0});
		} catch (error) {
			this.logger.warn(`Claude layout mapping call failed: ${failureKind(error)}`);
			throw new LayoutMapperError('unavailable');
		}
		this.logger.log(
			formatClaudeUsage(
				{kind: 'layout mapping', items: input.rowCount},
				request,
				message,
				Date.now() - startedAt,
			),
		);
		await this.usage.record({accountId, kind: 'COLUMN_MAPPER'}, request.model, message.usage);
		if (
			message.stop_reason !== 'end_turn' ||
			message.content.some((block) => !['text', 'thinking', 'redacted_thinking'].includes(block.type))
		) {
			throw new LayoutMapperError('invalid');
		}
		const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch {
			throw new LayoutMapperError('invalid');
		}
		const answer = layoutAnswerSchema.safeParse(parsed);
		if (!answer.success) throw new LayoutMapperError('invalid');
		return answer.data;
	}
}

function failureKind(error: unknown): string {
	if (error instanceof Anthropic.APIError && error.status)
		return [error.status, error.type].filter(Boolean).join(' ');
	return safeErrorName(error);
}
