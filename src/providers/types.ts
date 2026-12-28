/**
 * Shared provider-adapter contract: a pure request-build/response-parse pair,
 * one adapter per provider. Transport (`requestUrl`, status codes, timeout,
 * key redaction) lives once in `src/runs/executeRun.ts`.
 */

import type { RequestUrlParam } from 'obsidian';

export interface RequestOptions {
	/** Upper bound for the reply, reasoning included. Only Anthropic requires one. */
	maxOutputTokens?: number;
	/** Only for the `compatible` format. */
	baseUrl?: string;
}

export interface TokenUsage {
	inputTokens?: number;
	outputTokens?: number;
}

export interface ProviderReply {
	text: string;
	/** True when the provider stopped at a token limit, so `text` is incomplete. */
	truncated: boolean;
	usage: TokenUsage;
}

export interface ProviderAdapter {
	buildRequest(
		apiKey: string,
		model: string,
		prompt: string,
		systemPrompt?: string,
		options?: RequestOptions
	): RequestUrlParam;
	/** Throws a readable error when the body carries no answer text. */
	parseResponse(body: unknown, providerName?: string): ProviderReply;
}
