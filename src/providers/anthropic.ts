/**
 * Anthropic adapter, on the Messages API. `max_tokens` is REQUIRED by that
 * endpoint (omitting it is a 400) and it also covers the model's reasoning,
 * so a low value can cut an answer short; `parseResponse` reports that.
 * `throw: false` leaves status handling to `executeRun.ts`.
 */

import type { RequestUrlParam } from 'obsidian';
import { t } from '../i18n';
import { DEFAULT_MAX_OUTPUT_TOKENS } from '../settings/settingsSchema';
import type { ProviderReply, RequestOptions } from './types';

export function buildRequest(
	apiKey: string,
	model: string,
	prompt: string,
	systemPrompt?: string,
	options: RequestOptions = {}
): RequestUrlParam {
	return {
		url: 'https://api.anthropic.com/v1/messages',
		method: 'POST',
		contentType: 'application/json',
		headers: {
			'x-api-key': apiKey,
			'anthropic-version': '2023-06-01',
			'anthropic-dangerous-direct-browser-access': 'true',
		},
		body: JSON.stringify({
			model,
			max_tokens: options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
			...(systemPrompt ? { system: systemPrompt } : {}),
			messages: [{ role: 'user', content: prompt }],
		}),
		throw: false,
	};
}

interface MessagesBody {
	content?: Array<{ type: string; text?: string }>;
	stop_reason?: string | null;
	usage?: { input_tokens?: number; output_tokens?: number };
}

export function parseResponse(body: unknown): ProviderReply {
	const parsed = (body ?? {}) as MessagesBody;
	const text = (parsed.content ?? [])
		.filter((block) => block.type === 'text')
		.map((block) => block.text ?? '')
		.join('');
	const reason = parsed.stop_reason ?? undefined;
	const truncated = reason === 'max_tokens' || reason === 'model_context_window_exceeded';
	if (!text) {
		if (truncated) throw new Error(`${t('provider.onlyThinking', { provider: 'Anthropic' })} ${t('run.raiseLimit')}`);
		throw new Error(
			reason
				? t('provider.noTextReason', { provider: 'Anthropic', reason })
				: t('provider.noText', { provider: 'Anthropic' })
		);
	}
	return {
		text,
		truncated,
		usage: { inputTokens: parsed.usage?.input_tokens, outputTokens: parsed.usage?.output_tokens },
	};
}
