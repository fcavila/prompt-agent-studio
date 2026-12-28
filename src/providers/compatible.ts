/**
 * Any server that speaks OpenAI's Chat Completions format: Ollama, LM Studio,
 * vLLM, OpenRouter. The address comes from the settings, and the key is
 * optional because local servers rarely ask for one.
 */

import type { RequestUrlParam } from 'obsidian';
import { t } from '../i18n';
import { PROVIDER_LABELS } from '../settings/settingsSchema';
import type { ProviderReply, RequestOptions } from './types';

export function endpoint(baseUrl: string, path: string): string {
	return `${baseUrl.trim().replace(/\/+$/, '')}/${path}`;
}

export function bearer(apiKey: string): Record<string, string> {
	return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

/** True for a complete http(s) address without credentials in it. */
export function isUsableBaseUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return /^https?:$/.test(url.protocol) && !url.username && !url.password;
	} catch {
		return false;
	}
}

/** True when a key can be sent there without anyone on the network reading it: HTTPS, or this same computer. */
export function isPrivateAddress(baseUrl: string): boolean {
	const { protocol, hostname } = new URL(baseUrl);
	return protocol === 'https:' || /^(localhost|127(\.\d+){3}|\[::1\])$/.test(hostname);
}

export function isSameServer(a: string, b: string): boolean {
	return new URL(a).origin === new URL(b).origin;
}

export function buildRequest(
	apiKey: string,
	model: string,
	prompt: string,
	systemPrompt?: string,
	options: RequestOptions = {}
): RequestUrlParam {
	return {
		url: endpoint(options.baseUrl ?? '', 'chat/completions'),
		method: 'POST',
		contentType: 'application/json',
		headers: bearer(apiKey),
		body: JSON.stringify({
			model,
			messages: [
				...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
				{ role: 'user', content: prompt },
			],
			stream: false,
		}),
		throw: false,
	};
}

interface ChatCompletionsBody {
	choices?: Array<{
		message?: { content?: string | Array<{ text?: string }> | null; refusal?: string | null };
		finish_reason?: string | null;
	}>;
	usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

export function parseResponse(body: unknown): ProviderReply {
	const { choices, usage } = (body ?? {}) as ChatCompletionsBody;
	const choice = choices?.[0];
	const content = choice?.message?.content;
	const joined = Array.isArray(content) ? content.map((part) => part.text ?? '').join('') : content;
	const text = joined || choice?.message?.refusal || '';
	const truncated = choice?.finish_reason === 'length';
	if (!text) {
		const provider = PROVIDER_LABELS.custom;
		throw new Error(t(truncated ? 'provider.onlyThinking' : 'provider.noText', { provider }));
	}
	return { text, truncated, usage: { inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens } };
}
