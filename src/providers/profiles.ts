/**
 * The providers a prompt can run on: three built in, plus any server the user
 * adds. The list is synced with the vault; what allows a server to be used on
 * this computer is not (see `settings/providerKeys.ts`).
 */

import { isUsableBaseUrl } from './compatible';

/** Decides how a request is written and an answer is read. */
export type ProviderFormat = 'openai' | 'anthropic' | 'google' | 'compatible';

export type ProviderId = string;

export interface ProviderProfile {
	/** Saved in the notes as `llm_provider`, so it never changes. */
	id: ProviderId;
	name: string;
	format: ProviderFormat;
	/** Only for `compatible`; the others have a fixed address. */
	baseUrl?: string;
}

export const BUILT_IN_PROFILES: readonly ProviderProfile[] = [
	{ id: 'openai', name: 'OpenAI', format: 'openai' },
	{ id: 'anthropic', name: 'Anthropic', format: 'anthropic' },
	{ id: 'google', name: 'Google', format: 'google' },
];

/** Up to 2.1 there was a single server of this kind. Its id stays valid in the notes that use it. */
export const LEGACY_CUSTOM_ID = 'custom';
export const LEGACY_CUSTOM_NAME = 'OpenAI-compatible';

/** Addresses taken from each provider's own documentation or official code. */
export const PRESETS: ReadonlyArray<{ id: ProviderId; name: string; baseUrl: string }> = [
	{ id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
	{ id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1' },
	{ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
	{ id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
	{ id: 'xai', name: 'xAI', baseUrl: 'https://api.x.ai/v1' },
	{ id: 'ollama', name: 'Ollama', baseUrl: 'http://localhost:11434/v1' },
	{ id: 'lmstudio', name: 'LM Studio', baseUrl: 'http://localhost:1234/v1' },
];

export function listProfiles(added: readonly ProviderProfile[] = []): ProviderProfile[] {
	return [...BUILT_IN_PROFILES, ...added];
}

export function findProfile(added: readonly ProviderProfile[] | undefined, id: unknown): ProviderProfile | undefined {
	return listProfiles(added).find((profile) => profile.id === id);
}

export function providerName(added: readonly ProviderProfile[] | undefined, id: ProviderId): string {
	return findProfile(added, id)?.name ?? id;
}

/** `name` as an id no other profile has. */
export function freeProfileId(added: readonly ProviderProfile[], name: string): ProviderId {
	const base =
		name
			.normalize('NFD')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'server';
	let id = base;
	for (let n = 2; id === LEGACY_CUSTOM_ID || findProfile(added, id); n++) id = `${base}-${n}`;
	return id;
}

/** The synced list as read from disk: anything malformed is dropped, and a built-in cannot be replaced. */
export function readProfiles(saved: unknown): ProviderProfile[] {
	const profiles: ProviderProfile[] = [];
	for (const entry of Array.isArray(saved) ? (saved as unknown[]) : []) {
		const { id, name, baseUrl } = (entry ?? {}) as Record<string, unknown>;
		if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id) || findProfile(profiles, id)) continue;
		if (typeof name !== 'string' || !name.trim()) continue;
		if (typeof baseUrl !== 'string' || !isUsableBaseUrl(baseUrl)) continue;
		profiles.push({ id, name: name.trim(), format: 'compatible', baseUrl });
	}
	return profiles;
}
