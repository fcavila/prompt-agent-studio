/**
 * Cost of a run. A price typed in the settings always wins; the others come
 * from the public list of the LiteLLM project, downloaded only when the user
 * asks. A price that is not known stays unknown: never a guess.
 *
 * Typed format, in US$ per million tokens: `model: input / output`, one per line.
 */

import { requestUrl } from 'obsidian';
import type { App } from 'obsidian';
import { findProfile, PRESETS } from '../providers/profiles';
import type { ProviderProfile } from '../providers/profiles';
import type { TokenUsage } from '../providers/types';
import { staysOnThisComputer } from '../privacy/privateNotes';
import type { PluginSettings } from '../settings/settingsSchema';
import type { ProviderModelChoice } from './modelChoice';

export interface ModelPrice {
	input: number;
	output: number;
}

export type PriceOf = (choice: ProviderModelChoice) => ModelPrice | undefined;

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

/** Undefined when the price or the token count is unknown. */
export function costOf(price: ModelPrice | undefined, usage: TokenUsage): number | undefined {
	if (!price || usage.inputTokens === undefined || usage.outputTokens === undefined) return undefined;
	return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
}

export const PRICE_LIST_URL =
	'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
const STORAGE_KEY = 'prompt-agent-studio-prices';
/** Provider in the list, and the prefix its models have there. */
const LISTED = { openai: '', anthropic: '', gemini: 'gemini/', openrouter: 'openrouter/', mistral: 'mistral/', deepseek: 'deepseek/', groq: 'groq/', xai: 'xai/' };

interface PriceList {
	updatedAt: string;
	/** `provider:model` → [input, output], in US$ per million tokens. */
	prices: Record<string, [number, number]>;
}

export function readPriceList(app: App): PriceList | null {
	return app.loadLocalStorage(STORAGE_KEY) as PriceList | null;
}

/** Keeps only text models of the providers the plugin knows. Anything malformed is left out. */
export function condensePrices(body: unknown): PriceList['prices'] {
	const prices: PriceList['prices'] = {};
	for (const [name, entry] of Object.entries((body ?? {}) as Record<string, unknown>)) {
		const { litellm_provider, mode, input_cost_per_token, output_cost_per_token } = (entry ?? {}) as Record<string, unknown>;
		if (typeof litellm_provider !== 'string' || !Object.keys(LISTED).includes(litellm_provider)) continue;
		if (mode !== 'chat' && mode !== 'responses') continue;
		const values = [input_cost_per_token, output_cost_per_token].map((cost) =>
			typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? Number((cost * 1_000_000).toFixed(6)) : undefined
		);
		const [input, output] = values;
		// Zero for both usually means nobody filled it in.
		if (input === undefined || output === undefined || (input + output === 0 && !name.endsWith(':free'))) continue;
		const prefix = LISTED[litellm_provider as keyof typeof LISTED];
		const model = prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name;
		prices[`${litellm_provider}:${model}`] = [input, output];
	}
	return prices;
}

/** Sends nothing about the user or the vault: it is a plain download. Returns how many prices it has. */
export async function updatePriceList(app: App): Promise<number> {
	const response = await requestUrl({ url: PRICE_LIST_URL, throw: false });
	if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
	const prices = condensePrices(JSON.parse(response.text));
	const count = Object.keys(prices).length;
	if (count === 0) throw new Error('empty list');
	app.saveLocalStorage(STORAGE_KEY, { updatedAt: new Date().toISOString(), prices } satisfies PriceList);
	return count;
}

/** The provider's name in the list. A server the user added is recognized by its address, not by the name they gave it. */
function listedProvider({ format, baseUrl }: ProviderProfile): string | undefined {
	if (format === 'openai' || format === 'anthropic') return format;
	if (format === 'google') return 'gemini';
	const host = new URL(baseUrl ?? '').host;
	return PRESETS.find((preset) => new URL(preset.baseUrl).host === host)?.id;
}

export function priceLookup(app: App, settings: Pick<PluginSettings, 'modelPrices' | 'providers'>): PriceOf {
	const typed = parsePrices(settings.modelPrices).prices;
	const listed = readPriceList(app)?.prices ?? {};
	return ({ provider, model }) => {
		const own = typed.get(model);
		if (own) return own;
		const profile = findProfile(settings.providers, provider);
		if (!profile) return undefined;
		if (staysOnThisComputer(profile, model)) return { input: 0, output: 0 };
		const service = listedProvider(profile);
		// A dated release costs the same as the model it is a release of.
		const price = [model, model.replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2})$/, '')]
			.map((name) => listed[`${service}:${name}`])
			.find(Boolean);
		return price && { input: price[0], output: price[1] };
	};
}

/** On the high side for most languages, so a limit is reached early rather than late. */
export const roughTokens = (text: string) => Math.ceil(text.length / 3);
