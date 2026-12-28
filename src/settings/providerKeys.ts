/**
 * What this computer may use to reach each provider: which secret of
 * Obsidian's keychain is its key, and, for a server the user added, which
 * address was approved here. The keychain and these choices stay on this
 * device. The provider list is synced, so an address changed on another
 * device, or in `data.json` by something else, receives nothing until it is
 * approved here again.
 */

import { Notice, Platform } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { isPrivateAddress } from '../providers/compatible';
import { BUILT_IN_PROFILES, findProfile, providerName } from '../providers/profiles';
import type { ProviderId, ProviderProfile } from '../providers/profiles';
import { deobfuscate } from './secretStore';
import type { PluginSettings, ProviderBinding } from './settingsSchema';

/** Where versions up to 2.1 kept each key. Still the default, so nobody has to choose it again. */
export function defaultSecretName(provider: ProviderId): string {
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

function bindingOf(settings: PluginSettings, provider: ProviderId): ProviderBinding {
	return settings.providerBindings?.[provider] ?? {};
}

export function bind(settings: PluginSettings, provider: ProviderId, change: ProviderBinding): void {
	settings.providerBindings = {
		...settings.providerBindings,
		[provider]: { ...bindingOf(settings, provider), ...change },
	};
}

/** The name of the secret in use; empty when there is none. */
export function secretNameOf(app: App, settings: PluginSettings, provider: ProviderId): string {
	const { secret } = bindingOf(settings, provider);
	if (secret !== undefined) return secret;
	const name = defaultSecretName(provider);
	return app.secretStorage.getSecret(name) ? name : '';
}

/** The key without any user-facing notice. */
export function peekProviderKey(app: App, settings: PluginSettings, provider: ProviderId): string | null {
	const name = secretNameOf(app, settings, provider);
	if (name) return app.secretStorage.getSecret(name) || null;
	return bindingOf(settings, provider).secret === undefined ? readLegacyKey(settings, provider) : null;
}

export type MissingAccess = 'profile' | 'key' | 'url' | 'https' | 'approval';
export type ProviderAccess =
	| { ok: true; apiKey: string; profile: ProviderProfile }
	| { ok: false; missing: MissingAccess };

/** Undefined for `key`: each place words that one in its own way. */
export function addressProblem(missing: MissingAccess): string | undefined {
	switch (missing) {
		case 'key':
			return undefined;
		case 'url':
			return t('run.noUrl');
		case 'https':
			return t('run.needsHttps');
		case 'approval':
			return t('run.needsApproval');
		case 'profile':
			return t('run.noProfile');
	}
}

export function isApproved(settings: PluginSettings, profile: ProviderProfile): boolean {
	if (!profile.baseUrl) return true;
	return bindingOf(settings, profile.id).server === new URL(profile.baseUrl).origin;
}

/** Lets this device send prompts, and the key when there is one, to the profile's current address. */
export function approveServer(settings: PluginSettings, profile: ProviderProfile): void {
	if (profile.baseUrl) bind(settings, profile.id, { server: new URL(profile.baseUrl).origin });
}

/** What a call needs. The profile returned is a copy: a later change of address does not redirect a call already allowed. */
export function getProviderAccess(app: App, settings: PluginSettings, provider: ProviderId): ProviderAccess {
	const found = findProfile(settings.providers, provider);
	if (!found) return { ok: false, missing: 'profile' };
	const profile = { ...found };
	if (profile.format === 'compatible') {
		if (!profile.baseUrl) return { ok: false, missing: 'url' };
		if (!isApproved(settings, profile)) return { ok: false, missing: 'approval' };
		const apiKey = peekProviderKey(app, settings, provider) ?? '';
		if (apiKey && !isPrivateAddress(profile.baseUrl)) return { ok: false, missing: 'https' };
		return { ok: true, apiKey, profile };
	}
	const apiKey = peekProviderKey(app, settings, provider);
	if (apiKey) return { ok: true, apiKey, profile };
	if (settings.providerKeys[provider]) {
		new Notice(t('set.keyUnreadable', { provider: providerName(settings.providers, provider) }), 0);
	}
	return { ok: false, missing: 'key' };
}

/**
 * Moves keys saved by 1.0 into secret storage. The old copy is dropped only
 * after the new one reads back correctly; a key this device cannot decipher
 * stays put for the device that wrote it. Returns whether `settings` changed.
 */
export function migrateLegacyKeys(app: App, settings: PluginSettings): boolean {
	let changed = false;
	for (const { id } of BUILT_IN_PROFILES) {
		const legacy = readLegacyKey(settings, id);
		if (!legacy) continue;
		const name = defaultSecretName(id);
		try {
			if (!app.secretStorage.getSecret(name)) {
				app.secretStorage.setSecret(name, legacy);
				if (app.secretStorage.getSecret(name) !== legacy) continue;
			}
			delete settings.providerKeys[id];
			changed = true;
		} catch (error) {
			console.error(`Prompt and Agent Studio: could not migrate the ${id} key`, error);
		}
	}
	return changed;
}
