/**
 * OpenAI adapter, on the Responses API. `throw: false` leaves status handling
 * to `executeRun.ts`.
 */

import type { RequestUrlParam } from 'obsidian';
import { t } from '../i18n';
import type { ProviderReply } from './types';

export function buildRequest(
	apiKey: string,
	model: string,
	prompt: string,
	systemPrompt?: string
): RequestUrlParam {
	return {
		url: 'https://api.openai.com/v1/responses',
		method: 'POST',
		contentType: 'application/json',
		headers: { Authorization: `Bearer ${apiKey}` },
		body: JSON.stringify({
			model,
			...(systemPrompt ? { instructions: systemPrompt } : {}),
			input: prompt,
			// The API keeps responses by default; nothing here ever reads them back.
			store: false,
		}),
		throw: false,
	};
}

interface ResponsesBody {
	status?: string;
	incomplete_details?: { reason?: string } | null;
	output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
	usage?: { input_tokens?: number; output_tokens?: number } | null;
}

export function parseResponse(body: unknown): ProviderReply {
	const parsed = (body ?? {}) as ResponsesBody;
	const parts = (parsed.output ?? [])
		.filter((item) => item.type === 'message')
		.flatMap((item) => item.content ?? []);
	const text = parts.map((part) => part.text ?? part.refusal ?? '').join('');
	const reason = parsed.incomplete_details?.reason;
	const truncated = parsed.status === 'incomplete' && reason === 'max_output_tokens';
	if (!text) {
		if (truncated) throw new Error(t('provider.onlyThinking', { provider: 'OpenAI' }));
		throw new Error(
			reason
				? t('provider.noTextReason', { provider: 'OpenAI', reason })
				: t('provider.noText', { provider: 'OpenAI' })
		);
	}
	return {
		text,
		truncated,
		usage: { inputTokens: parsed.usage?.input_tokens, outputTokens: parsed.usage?.output_tokens },
	};
}
