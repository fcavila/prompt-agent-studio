import { PROVIDER_IDS } from '../settings/settingsSchema';
import type { ProviderId } from '../settings/settingsSchema';

export interface ProviderModelChoice {
	provider: ProviderId;
	model: string;
}

/** Resolves `undefined` when the user dismisses the picker. */
export type OpenModelModal = () => Promise<ProviderModelChoice | undefined>;

/** The provider and model saved in a note, or `undefined` unless both are usable. */
export function readModelChoice(frontmatter: Record<string, unknown>): ProviderModelChoice | undefined {
	const provider = PROVIDER_IDS.find((id) => id === frontmatter.llm_provider);
	const model = frontmatter.llm_model;
	return provider && typeof model === 'string' && model.trim() ? { provider, model } : undefined;
}

export function writeModelChoice(frontmatter: Record<string, unknown>, choice: ProviderModelChoice): void {
	frontmatter.llm_provider = choice.provider;
	frontmatter.llm_model = choice.model;
}
