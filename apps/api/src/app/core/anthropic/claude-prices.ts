import type {Usage} from '@anthropic-ai/sdk/resources/messages';

/** Anthropic prices in USD per million tokens; `cacheWrite` is the 5-minute cache's price, the only cache Wisp uses. */
type ClaudePrice = {input: number; cacheRead: number; cacheWrite: number; output: number};

/**
 * Anthropic's list prices for the models Wisp is configured with. Haiku 5.5 charges these for prompts up to 100K
 * tokens, far above any Wisp request.
 */
const CLAUDE_PRICES: Readonly<Record<string, ClaudePrice>> = {
	'claude-haiku-5-5': {input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5},
	'claude-sonnet-5-5': {input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10},
};

const TOKENS_PER_PRICED_UNIT = 1_000_000;
const THOUSANDTHS_PER_DOLLAR = 1000;

function inWholeThousandths(usdPerMillionTokens: number): number {
	return Math.round(usdPerMillionTokens * THOUSANDTHS_PER_DOLLAR);
}

export function claudeCallCost(
	model: string,
	usage: Pick<Usage, 'input_tokens' | 'cache_read_input_tokens' | 'cache_creation_input_tokens' | 'output_tokens'>,
): string | null {
	const price = CLAUDE_PRICES[model];
	if (!price) return null;
	const thousandths =
		usage.input_tokens * inWholeThousandths(price.input) +
		(usage.cache_read_input_tokens ?? 0) * inWholeThousandths(price.cacheRead) +
		(usage.cache_creation_input_tokens ?? 0) * inWholeThousandths(price.cacheWrite) +
		usage.output_tokens * inWholeThousandths(price.output);
	return (thousandths / (THOUSANDTHS_PER_DOLLAR * TOKENS_PER_PRICED_UNIT)).toFixed(9);
}
