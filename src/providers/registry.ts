import type { ProviderFormat } from './profiles';
import type { ProviderAdapter } from './types';
import * as openai from './openai';
import * as anthropic from './anthropic';
import * as google from './google';
import * as compatible from './compatible';

const ADAPTERS: Record<ProviderFormat, ProviderAdapter> = { openai, anthropic, google, compatible };

export function getAdapter(format: ProviderFormat): ProviderAdapter {
	return ADAPTERS[format];
}
