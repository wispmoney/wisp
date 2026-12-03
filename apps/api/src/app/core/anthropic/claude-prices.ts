import type {Usage} from '@anthropic-ai/sdk/resources/messages';

/** USD per million tokens; cache writes are the 5-minute cache's, the only one Wisp uses. */
type ClaudePrice = {input: number; cacheRead: number; cacheWrite: number; output: number};

/**
 * Anthropic's list prices for the models Wisp is configured with. Haiku 5.5 charges these for prompts up to 100K
 * tokens, far above any Wisp request.
 */
const CLAUDE_PRICES: Readonly<Record<string, ClaudePrice>> = {
	'claude-haiku-5-5': {input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5},
	'claude-sonnet-5-5': {input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10},
};

/** A call's cost in USD at list price, to nine decimals; null for a model without a list price here. */
export function claudeCallCost(
	model: string,
	usage: Pick<Usage, 'input_tokens' | 'cache_read_input_tokens' | 'cache_creation_input_tokens' | 'output_tokens'>,
): string | null {
	const price = CLAUDE_PRICES[model];
	if (!price) return null;
	// In thousandths of a dollar per million tokens, every price is a whole number, so the sum is exact.
	const scaled =
		usage.input_tokens * Math.round(price.input * 1000) +
		(usage.cache_read_input_tokens ?? 0) * Math.round(price.cacheRead * 1000) +
		(usage.cache_creation_input_tokens ?? 0) * Math.round(price.cacheWrite * 1000) +
		usage.output_tokens * Math.round(price.output * 1000);
	return (scaled / 1e9).toFixed(9);
}
