/**
 * The one place that talks to a provider. `runPrompt.ts` and
 * `playgroundRun.ts` only differ in where the prompt comes from and where the
 * outcome is shown; transport, timeout, HTTP errors and key redaction are the
 * same for both and live here.
 */

import { requestUrl } from 'obsidian';
import type { RequestUrlResponse } from 'obsidian';
import { errorText, t } from '../i18n';
import { getAdapter } from '../providers/registry';
import type { ProviderReply } from '../providers/types';
import { DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_TIMEOUT_MINUTES } from '../settings/settingsSchema';
import type { PluginSettings, ProviderId } from '../settings/settingsSchema';

export interface RunRequest {
	provider: ProviderId;
	model: string;
	apiKey: string;
	prompt: string;
	systemPrompt?: string;
	settings: PluginSettings;
}

export type RunOutcome =
	| ({ ok: true } & ProviderReply)
	| { ok: false; reason: 'request-failed' | 'timeout' | 'http-error' | 'parse-failed'; error: string };

export function timeoutMinutes(settings: PluginSettings): number {
	return settings.requestTimeoutMinutes ?? DEFAULT_TIMEOUT_MINUTES;
}

/** Removes the key, raw and percent-encoded, from text about to be shown or saved. */
export function redact(text: string, secret: string): string {
	// Splitting by nothing would put the mark between every character.
	if (!secret) return text;
	return text.split(secret).join('[REDACTED]').split(encodeURIComponent(secret)).join('[REDACTED]');
}

/** `response.json` is a getter that throws on a non-JSON body (a proxy's HTML error page, for one). */
function readJson(response: RequestUrlResponse): unknown {
	try {
		return response.json as unknown;
	} catch {
		return undefined;
	}
}

/** Finds a human-readable message in the error shapes the three providers use. */
export function extractErrorBodyMessage(body: unknown): string | undefined {
	if (body === null || typeof body !== 'object') return undefined;
	const record = body as Record<string, unknown>;
	const error = record.error;
	if (typeof error === 'string' && error.trim()) return error;
	if (error && typeof error === 'object') {
		const message = (error as Record<string, unknown>).message;
		if (typeof message === 'string' && message.trim()) return message;
	}
	if (typeof record.message === 'string' && record.message.trim()) return record.message;
	return undefined;
}

class TimeoutError extends Error {}

/** `requestUrl` cannot be aborted, so a late answer is ignored rather than cancelled. */
function withTimeout<T>(promise: Promise<T>, minutes: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new TimeoutError(t('run.timeout', { minutes }))), minutes * 60_000);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function executeRun(request: RunRequest): Promise<RunOutcome> {
	const { provider, model, apiKey, prompt, systemPrompt, settings } = request;
	const adapter = getAdapter(provider);

	let response: RequestUrlResponse;
	try {
		response = await withTimeout(
			Promise.resolve(
				requestUrl({
					...adapter.buildRequest(apiKey, model, prompt, systemPrompt, {
						maxOutputTokens: settings.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
						baseUrl: settings.customBaseUrl,
					}),
					throw: false,
				})
			),
			timeoutMinutes(settings)
		);
	} catch (error) {
		return {
			ok: false,
			reason: error instanceof TimeoutError ? 'timeout' : 'request-failed',
			error: redact(errorText(error), apiKey),
		};
	}

	const body = readJson(response);
	if (response.status < 200 || response.status >= 300) {
		const message = extractErrorBodyMessage(body);
		const error = message ? `HTTP ${response.status}: ${message}` : `HTTP ${response.status}`;
		return { ok: false, reason: 'http-error', error: redact(error, apiKey) };
	}

	try {
		return { ok: true, ...adapter.parseResponse(body) };
	} catch (error) {
		return { ok: false, reason: 'parse-failed', error: redact(errorText(error), apiKey) };
	}
}

/** The answer as shown to the user, with a warning appended when it is incomplete. */
export function answerText(reply: ProviderReply, provider: ProviderId): string {
	if (!reply.truncated) return reply.text;
	// Only Anthropic is sent the plugin's own limit; elsewhere the limit is the model's.
	const hint = provider === 'anthropic' ? ` ${t('run.raiseLimit')}` : '';
	return `${reply.text}\n\n_${t('run.truncated')}${hint}_`;
}
