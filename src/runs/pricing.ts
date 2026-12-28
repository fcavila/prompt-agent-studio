/**
 * Cost of a run from the prices the user typed in the settings. No price is
 * built in: they change often, and a wrong cost is worse than none.
 *
 * Format, in US$ per million tokens: `model: input / output`, one per line.
 */

import type { TokenUsage } from '../providers/types';

export interface ModelPrice {
	input: number;
	output: number;
}

const NUMBER = '\\d+(?:[.,]\\d+)?';
const LINE = new RegExp(`^(.+?)\\s*[:=]\\s*(${NUMBER})\\s*/\\s*(${NUMBER})$`);

export function parsePrices(text = ''): { prices: Map<string, ModelPrice>; invalid: string[] } {
	const prices = new Map<string, ModelPrice>();
	const invalid: string[] = [];
	for (const line of text.split('\n').map((candidate) => candidate.trim())) {
		if (!line || line.startsWith('#')) continue;
		const [, model, input, output] = LINE.exec(line) ?? [];
		if (model && input && output) prices.set(model, { input: toNumber(input), output: toNumber(output) });
		else invalid.push(line);
	}
	return { prices, invalid };
}

const toNumber = (text: string) => Number(text.replace(',', '.'));

/** Undefined when the price or the token count is unknown: never a guess. */
export function costOf(prices: Map<string, ModelPrice>, model: string, usage: TokenUsage): number | undefined {
	const price = prices.get(model);
	if (!price || usage.inputTokens === undefined || usage.outputTokens === undefined) return undefined;
	return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
}
