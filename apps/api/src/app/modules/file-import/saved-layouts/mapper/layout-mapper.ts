import Anthropic from '@anthropic-ai/sdk';
import type {MessageCreateParamsNonStreaming} from '@anthropic-ai/sdk/resources/messages';
import {Injectable, Logger} from '@nestjs/common';

import {ClaudeCalls} from '@core/anthropic/claude-calls.service';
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

@Injectable()
export class LayoutMapper {
	private readonly logger = new Logger(LayoutMapper.name);
	private readonly model: string;

	constructor(
		configurationService: ConfigurationService,
		private readonly claude: ClaudeCalls,
	) {
		this.model = configurationService.get('FILE_IMPORT_MAPPER_MODEL');
	}

	async mapLayout(input: LayoutMapperInput, accountId: string): Promise<LayoutAnswer> {
		if (!this.claude.isConfigured()) throw new LayoutMapperError('unavailable');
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
		try {
			message = await this.claude.create(
				{
					kind: 'layout mapping',
					items: input.rowCount,
					timeoutMs: LAYOUT_MAPPER_TIMEOUT_MS,
					usage: {accountId, kind: 'COLUMN_MAPPER'},
				},
				request,
			);
		} catch (error) {
			this.logger.warn(`Claude layout mapping call failed: ${failureKind(error)}`);
			throw new LayoutMapperError('unavailable');
		}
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
