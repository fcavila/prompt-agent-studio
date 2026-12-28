import { findProfile } from '../providers/profiles';
import type { ProviderId } from '../providers/profiles';
import type { PluginSettings } from '../settings/settingsSchema';

export interface ProviderModelChoice {
	provider: ProviderId;
	model: string;
}

/** Resolves `undefined` when the user dismisses the picker. */
export type OpenModelModal = () => Promise<ProviderModelChoice | undefined>;

/** The provider and model saved in a note, or `undefined` unless both are usable. A provider the user removed is not. */
export function readModelChoice(
	frontmatter: Record<string, unknown>,
	{ providers }: Pick<PluginSettings, 'providers'>
): ProviderModelChoice | undefined {
	const provider = findProfile(providers, frontmatter.llm_provider)?.id;
	const model = frontmatter.llm_model;
	return provider && typeof model === 'string' && model.trim() ? { provider, model } : undefined;
}

export function writeModelChoice(frontmatter: Record<string, unknown>, choice: ProviderModelChoice): void {
	frontmatter.llm_provider = choice.provider;
	frontmatter.llm_model = choice.model;
}
