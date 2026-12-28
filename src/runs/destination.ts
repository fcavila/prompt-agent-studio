import type { App } from 'obsidian';
import { t } from '../i18n';
import type { Destination } from '../privacy/outgoing';
import { providerName } from '../providers/profiles';
import { addressProblem, getProviderAccess } from '../settings/providerKeys';
import type { PluginSettings } from '../settings/settingsSchema';
import type { ProviderModelChoice } from './modelChoice';

/** Throws, with the reason to show, when the provider cannot be used on this device. */
export function destinationFor(app: App, settings: PluginSettings, { provider, model }: ProviderModelChoice): Destination {
	const access = getProviderAccess(app, settings, provider);
	if (access.ok) return { ...access, model };
	throw new Error(addressProblem(access.missing) ?? t('run.noKey', { provider: providerName(settings.providers, provider) }));
}
