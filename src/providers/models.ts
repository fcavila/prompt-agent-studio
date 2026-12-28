/**
 * Model lists for the picker. `PROVIDER_MODELS` is the built-in fallback;
 * `ModelCatalog` replaces it with what each provider's own API reports for
 * the configured key, cached on this device for a day.
 */

import { requestUrl } from 'obsidian';
import type { App, RequestUrlParam } from 'obsidian';
import { bearer, endpoint } from './compatible';
import type { ProviderId } from '../settings/settingsSchema';

export interface ProviderModel {
	id: string;
	label: string;
}

export const PROVIDER_MODELS: Record<ProviderId, ProviderModel[]> = {
	openai: [
		{ id: 'gpt-6-luna', label: 'GPT-6 Luna' },
		{ id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
		{ id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
		{ id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' },
	],
	anthropic: [
		{ id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
		{ id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
		{ id: 'claude-opus-5-6', label: 'Claude Opus 5.6' },
		{ id: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
	],
	google: [
		{ id: 'gemini-flash-lite-latest', label: 'Gemini Flash Lite' },
		{ id: 'gemini-flash-latest', label: 'Gemini Flash' },
		{ id: 'gemini-pro-latest', label: 'Gemini Pro' },
	],
	// Depends on the server; there is nothing sensible to suggest.
	custom: [],
};

const CACHE_KEY = 'prompt-agent-studio-models';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** OpenAI lists every model it hosts; these are not text-chat models. */
const OPENAI_NON_TEXT = /audio|image|tts|transcribe|realtime|embedding|moderation|search|instruct|live/;

export function buildListRequest(provider: ProviderId, apiKey: string, baseUrl = ''): RequestUrlParam {
	switch (provider) {
		case 'openai':
			return {
				url: 'https://api.openai.com/v1/models',
				headers: { Authorization: `Bearer ${apiKey}` },
				throw: false,
			};
		case 'anthropic':
			return {
				url: 'https://api.anthropic.com/v1/models?limit=1000',
				headers: {
					'x-api-key': apiKey,
					'anthropic-version': '2023-06-01',
					'anthropic-dangerous-direct-browser-access': 'true',
				},
				throw: false,
			};
		case 'google':
			return {
				url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
				headers: { 'x-goog-api-key': apiKey },
				throw: false,
			};
		case 'custom':
			return { url: endpoint(baseUrl, 'models'), headers: bearer(apiKey), throw: false };
	}
}

export function parseModelList(provider: ProviderId, body: unknown): ProviderModel[] {
	if (provider === 'google') {
		const { models = [] } = (body ?? {}) as {
			models?: Array<{ name: string; displayName?: string; supportedGenerationMethods?: string[] }>;
		};
		return models
			.filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
			.map((m) => {
				const id = m.name.replace(/^models\//, '');
				return { id, label: m.displayName ?? id };
			});
	}
	const { data = [] } = (body ?? {}) as {
		data?: Array<{ id: string; display_name?: string; created?: number }>;
	};
	if (provider === 'anthropic') {
		return data.map((m) => ({ id: m.id, label: m.display_name ?? m.id }));
	}
	if (provider === 'custom') return data.map((m) => ({ id: m.id, label: m.id }));
	return data
		.filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !OPENAI_NON_TEXT.test(m.id))
		.sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
		.map((m) => ({ id: m.id, label: m.id }));
}

type ModelCache = Partial<Record<ProviderId, { fetchedAt: number; models: ProviderModel[]; baseUrl?: string }>>;

export class ModelCatalog {
	constructor(
		private app: App,
		private getKey: (provider: ProviderId) => string | null,
		private getBaseUrl: () => string = () => ''
	) {}

	/** Never rejects: no key, no network or an unexpected body all fall back to the built-in list. */
	async list(provider: ProviderId): Promise<ProviderModel[]> {
		const cache = (this.app.loadLocalStorage(CACHE_KEY) ?? {}) as ModelCache;
		const baseUrl = provider === 'custom' ? this.getBaseUrl() : undefined;
		// A list fetched from another address says nothing about this one.
		const cached = cache[provider]?.baseUrl === baseUrl ? cache[provider] : undefined;
		if (cached && Date.now() - cached.fetchedAt < CACHE_MAX_AGE_MS) return cached.models;

		const fallback = cached?.models ?? PROVIDER_MODELS[provider];
		const key = this.getKey(provider);
		if (key === null || key === undefined) return fallback;
		try {
			const response = await requestUrl(buildListRequest(provider, key, baseUrl));
			if (response.status !== 200) return fallback;
			const models = parseModelList(provider, response.json);
			if (models.length === 0) return fallback;
			const latest = (this.app.loadLocalStorage(CACHE_KEY) ?? {}) as ModelCache;
			this.app.saveLocalStorage(CACHE_KEY, { ...latest, [provider]: { fetchedAt: Date.now(), models, baseUrl } });
			return models;
		} catch {
			return fallback;
		}
	}
}
