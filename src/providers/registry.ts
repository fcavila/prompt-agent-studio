import type { ProviderId } from '../settings/settingsSchema';
import type { ProviderAdapter } from './types';
import * as openai from './openai';
import * as anthropic from './anthropic';
import * as google from './google';
import * as custom from './compatible';

const ADAPTERS: Record<ProviderId, ProviderAdapter> = { openai, anthropic, google, custom };

export function getAdapter(providerId: ProviderId): ProviderAdapter {
	return ADAPTERS[providerId];
}
