/**
 * Model lists for the picker. `PROVIDER_MODELS` is the built-in fallback;
 * `ModelCatalog` replaces it with what each provider's own API reports for
 * the configured key, cached on this device for a day.
 */

import { requestUrl } from 'obsidian';
import type { App, RequestUrlParam } from 'obsidian';
import { errorText } from '../i18n';
import { redact } from '../runs/redact';
import { bearer, endpoint } from './compatible';
import type { ProviderFormat, ProviderId, ProviderProfile } from './profiles';

export interface ProviderModel {
	id: string;
	label: string;
}

export const PROVIDER_MODELS: Record<ProviderFormat, ProviderModel[]> = {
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
	compatible: [],
};

const CACHE_KEY = 'prompt-agent-studio-models';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** OpenAI lists every model it hosts; these are not text-chat models. */
const OPENAI_NON_TEXT = /audio|image|tts|transcribe|realtime|embedding|moderation|search|instruct|live/;

export function buildListRequest({ format, baseUrl = '' }: ProviderProfile, apiKey: string): RequestUrlParam {
	switch (format) {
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
		case 'compatible':
			return { url: endpoint(baseUrl, 'models'), headers: bearer(apiKey), throw: false };
	}
}

export function parseModelList(format: ProviderFormat, body: unknown): ProviderModel[] {
	if (format === 'google') {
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
	if (format === 'anthropic') {
		return data.map((m) => ({ id: m.id, label: m.display_name ?? m.id }));
	}
	if (format === 'compatible') return data.map((m) => ({ id: m.id, label: m.id }));
	return data
		.filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !OPENAI_NON_TEXT.test(m.id))
		.sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
		.map((m) => ({ id: m.id, label: m.id }));
}

type ModelCache = Partial<Record<ProviderId, { fetchedAt: number; models: ProviderModel[]; baseUrl?: string }>>;

export type ConnectionTest = { ok: true; models: number } | { ok: false; error: string };

export class ModelCatalog {
	constructor(
		private app: App,
		/** The profile and key when a call is allowed right now; null otherwise. Shows no message. */
		private getAccess: (provider: ProviderId) => { profile: ProviderProfile; apiKey: string } | null
	) {}

	/** Never rejects: no key, no network or an unexpected body all fall back to the built-in list. */
	async list(profile: ProviderProfile): Promise<ProviderModel[]> {
		const { id, format, baseUrl } = profile;
		const cache = (this.app.loadLocalStorage(CACHE_KEY) ?? {}) as ModelCache;
		// A list fetched from another address says nothing about this one.
		const cached = cache[id]?.baseUrl === baseUrl ? cache[id] : undefined;
		if (cached && Date.now() - cached.fetchedAt < CACHE_MAX_AGE_MS) return cached.models;

		const fallback = cached?.models ?? PROVIDER_MODELS[format];
		const access = this.getAccess(id);
		if (!access) return fallback;
		try {
			const response = await requestUrl(buildListRequest(access.profile, access.apiKey));
			if (response.status !== 200) return fallback;
			const models = parseModelList(format, response.json);
			if (models.length === 0) return fallback;
			this.remember(access.profile, models);
			return models;
		} catch {
			return fallback;
		}
	}

	/** Asks the provider now, ignoring the cache, and reports what it answered. Sends no prompt, so it costs nothing. */
	async test(profile: ProviderProfile, apiKey: string): Promise<ConnectionTest> {
		const fail = (error: string): ConnectionTest => ({ ok: false, error: redact(error, apiKey) });
		try {
			// OpenRouter lists its models to anyone, so only this address says whether the key is valid.
			if (apiKey && profile.baseUrl && new URL(profile.baseUrl).hostname === 'openrouter.ai') {
				const key = await requestUrl({ url: endpoint(profile.baseUrl, 'key'), headers: bearer(apiKey), throw: false });
				if (key.status !== 200) return fail(`HTTP ${key.status}`);
			}
			const response = await requestUrl(buildListRequest(profile, apiKey));
			if (response.status !== 200) return fail(`HTTP ${response.status}`);
			const models = parseModelList(profile.format, response.json);
			if (models.length > 0) this.remember(profile, models);
			return { ok: true, models: models.length };
		} catch (error) {
			return fail(errorText(error));
		}
	}

	private remember({ id, baseUrl }: ProviderProfile, models: ProviderModel[]): void {
		const latest = (this.app.loadLocalStorage(CACHE_KEY) ?? {}) as ModelCache;
		this.app.saveLocalStorage(CACHE_KEY, { ...latest, [id]: { fetchedAt: Date.now(), models, baseUrl } });
	}
}
