/** Adding and testing a provider, from the settings or from the setup guide. */

import type { App } from 'obsidian';
import { t } from '../i18n';
import type { ModelCatalog } from '../providers/models';
import { freeProfileId } from '../providers/profiles';
import type { ProviderProfile } from '../providers/profiles';
import type { ProviderForm } from './ProviderFormModal';
import { addressProblem, approveServer, bind, getProviderAccess } from './providerKeys';
import type { PluginSettings } from './settingsSchema';

export function addProfile(settings: PluginSettings, { preset, name, baseUrl }: ProviderForm): ProviderProfile {
	const providers = settings.providers ?? [];
	const profile: ProviderProfile = { id: freeProfileId(providers, preset ?? name), name, format: 'compatible', baseUrl };
	settings.providers = [...providers, profile];
	// A new server starts without a key, even if an old one with the same id left a choice behind.
	bind(settings, profile.id, { secret: '' });
	approveServer(settings, profile);
	return profile;
}

export async function testProfile(
	app: App,
	settings: PluginSettings,
	catalog: ModelCatalog,
	profile: ProviderProfile
): Promise<{ ok: boolean; text: string }> {
	const access = getProviderAccess(app, settings, profile.id);
	if (!access.ok) {
		const text = addressProblem(access.missing) ?? t('provider.chooseKey');
		return { ok: false, text: text.replace(/^Prompt and Agent Studio: /, '') };
	}
	const result = await catalog.test(access.profile, access.apiKey);
	return result.ok
		? { ok: true, text: t('provider.connected', { count: result.models }) }
		: { ok: false, text: t('provider.failed', { error: result.error }) };
}
