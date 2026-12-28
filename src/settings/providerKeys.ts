/**
 * Provider API keys. They live in Obsidian's secret storage (1.11.4+), on
 * this device and outside the vault's synced files. 1.0 kept them in
 * `data.json`; `migrateLegacyKeys` moves them out.
 */

import { Notice, Platform } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { deobfuscate } from './secretStore';
import { isPrivateAddress } from '../providers/compatible';
import { PROVIDER_IDS, PROVIDER_LABELS } from './settingsSchema';
import type { PluginSettings, ProviderId } from './settingsSchema';

function secretId(provider: ProviderId): string {
	return `prompt-agent-studio-${provider}`;
}

/** Null when absent OR written by another device (1.0 derived the cipher key from the machine). */
function readLegacyKey(settings: PluginSettings, provider: ProviderId): string | null {
	const stored = settings.providerKeys[provider];
	if (!stored) return null;
	if (typeof stored === 'string') return stored;
	if (!Platform.isDesktopApp) return null;
	try {
		return deobfuscate(stored);
	} catch {
		return null;
	}
}

/** The key without any user-facing notice. */
export function peekProviderKey(app: App, settings: PluginSettings, provider: ProviderId): string | null {
	return app.secretStorage.getSecret(secretId(provider)) || readLegacyKey(settings, provider);
}

export function getProviderKey(app: App, settings: PluginSettings, provider: ProviderId): string | null {
	const key = peekProviderKey(app, settings, provider);
	if (!key && settings.providerKeys[provider]) {
		new Notice(t('set.keyUnreadable', { provider: PROVIDER_LABELS[provider] }), 0);
	}
	return key;
}

export type ProviderAccess = { ok: true; apiKey: string } | { ok: false; missing: 'key' | 'url' | 'https' };

/** Undefined for `key`: each place words that one in its own way. */
export function addressProblem(missing: 'key' | 'url' | 'https'): string | undefined {
	if (missing === 'key') return undefined;
	return t(missing === 'url' ? 'run.noUrl' : 'run.needsHttps');
}

/** What a call needs. The `custom` provider needs an address, and a key only if its server asks for one. */
export function getProviderAccess(app: App, settings: PluginSettings, provider: ProviderId): ProviderAccess {
	if (provider === 'custom') {
		if (!settings.customBaseUrl) return { ok: false, missing: 'url' };
		const apiKey = peekProviderKey(app, settings, provider) ?? '';
		if (apiKey && !isPrivateAddress(settings.customBaseUrl)) return { ok: false, missing: 'https' };
		return { ok: true, apiKey };
	}
	const apiKey = getProviderKey(app, settings, provider);
	return apiKey ? { ok: true, apiKey } : { ok: false, missing: 'key' };
}

export function setProviderKey(app: App, provider: ProviderId, value: string): void {
	app.secretStorage.setSecret(secretId(provider), value);
}

/** Secret storage has no delete call; an empty value reads back as "no key". */
export function removeProviderKey(app: App, provider: ProviderId): void {
	if (app.secretStorage.getSecret(secretId(provider))) {
		app.secretStorage.setSecret(secretId(provider), '');
	}
}

/**
 * Moves keys saved by 1.0 into secret storage. The old copy is dropped only
 * after the new one reads back correctly; a key this device cannot decipher
 * stays put for the device that wrote it. Returns whether `settings` changed.
 */
export function migrateLegacyKeys(app: App, settings: PluginSettings): boolean {
	let changed = false;
	for (const provider of PROVIDER_IDS) {
		const legacy = readLegacyKey(settings, provider);
		if (!legacy) continue;
		try {
			if (!app.secretStorage.getSecret(secretId(provider))) {
				setProviderKey(app, provider, legacy);
				if (app.secretStorage.getSecret(secretId(provider)) !== legacy) continue;
			}
			delete settings.providerKeys[provider];
			changed = true;
		} catch (error) {
			console.error(`Prompt and Agent Studio: could not migrate the ${provider} key`, error);
		}
	}
	return changed;
}
