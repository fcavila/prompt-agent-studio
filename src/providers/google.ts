/**
 * Google Gemini adapter, on `generateContent`. The key travels in a header,
 * never in the URL: transport errors can echo a URL back into a note.
 * `throw: false` leaves status handling to `executeRun.ts`.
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
		url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
		method: 'POST',
		contentType: 'application/json',
		headers: { 'x-goog-api-key': apiKey },
		body: JSON.stringify({
			...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
			contents: [{ role: 'user', parts: [{ text: prompt }] }],
		}),
		throw: false,
	};
}

interface GenerateContentBody {
	candidates?: Array<{
		content?: { parts?: Array<{ text?: string; thought?: boolean }> };
		finishReason?: string;
	}>;
	usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export function parseResponse(body: unknown): ProviderReply {
	const parsed = (body ?? {}) as GenerateContentBody;
	const candidate = parsed.candidates?.[0];
	const text = (candidate?.content?.parts ?? [])
		.filter((part) => !part.thought)
		.map((part) => part.text ?? '')
		.join('');
	const truncated = candidate?.finishReason === 'MAX_TOKENS';
	if (!text) {
		throw new Error(truncated ? t('provider.onlyThinking', { provider: 'Google' }) : t('provider.googleBlocked'));
	}
	const usage = parsed.usageMetadata;
	return {
		text,
		truncated,
		usage: {
			inputTokens: usage?.promptTokenCount,
			outputTokens:
				usage?.candidatesTokenCount === undefined
					? undefined
					: usage.candidatesTokenCount + (usage.thoughtsTokenCount ?? 0),
		},
	};
}
