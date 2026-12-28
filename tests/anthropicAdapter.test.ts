import { buildRequest, parseResponse } from '../src/providers/anthropic';

describe('Anthropic adapter', () => {
	it('buildRequest posts to the messages endpoint with an x-api-key header, anthropic-version, and a required max_tokens field', () => {
		const params = buildRequest('sk-ant-test-key', 'claude-sonnet-5', 'Summarize this note.');

		expect(params.url).toBe('https://api.anthropic.com/v1/messages');
		expect(params.method).toBe('POST');
		expect(params.contentType).toBe('application/json');
		expect(params.headers?.['x-api-key']).toBe('sk-ant-test-key');
		expect(params.headers?.['anthropic-version']).toBe('2023-06-01');
		expect(params.headers?.Authorization).toBeUndefined();
		expect(params.throw).toBe(false);

		const body = JSON.parse(params.body as string) as {
			model: string;
			max_tokens: number;
			messages: Array<{ role: string; content: string }>;
		};
		expect(body.model).toBe('claude-sonnet-5');
		expect(typeof body.max_tokens).toBe('number');
		expect(body.max_tokens).toBeGreaterThanOrEqual(8192);
		expect(body.messages).toEqual([{ role: 'user', content: 'Summarize this note.' }]);
		expect((body as { system?: string }).system).toBeUndefined();
	});

	it('parseResponse extracts the reply text from a fixture success body', () => {
		const fixture = { content: [{ type: 'text', text: 'Hello from Anthropic.' }] };
		expect(parseResponse(fixture)).toMatchObject({ text: 'Hello from Anthropic.', truncated: false });
	});

	it('parseResponse throws a readable error (not a raw TypeError) when the fixture has no text content', () => {
		expect(() => parseResponse({})).toThrow('Anthropic response contained no text.');
	});

	it('parseResponse flags a reply cut at max_tokens, and names a refusal or a limit spent on reasoning', () => {
		expect(parseResponse({ content: [{ type: 'text', text: 'Hel' }], stop_reason: 'max_tokens' }).truncated).toBe(true);
		expect(() => parseResponse({ content: [], stop_reason: 'refusal' })).toThrow('(reason: refusal)');
		expect(() => parseResponse({ content: [{ type: 'thinking' }], stop_reason: 'max_tokens' })).toThrow(
			'Raise "Maximum answer size"'
		);
	});

	it('buildRequest uses the configured output limit', () => {
		const params = buildRequest('k', 'm', 'p', undefined, { maxOutputTokens: 500 });
		expect(JSON.parse(params.body as string)).toMatchObject({ max_tokens: 500 });
	});

	// D-13 (07-03-PLAN.md Task 1): buildRequest() gains a 4th optional
	// systemPrompt param, mapped to the top-level `system` field.
	it('buildRequest with a system prompt sets the top-level system field, sibling to messages', () => {
		const params = buildRequest('sk-ant-test-key', 'claude-sonnet-5', 'Summarize this note.', 'You are a helpful agent.');

		const body = JSON.parse(params.body as string) as {
			system?: string;
			messages: Array<{ role: string; content: string }>;
		};
		expect(body.system).toBe('You are a helpful agent.');
		expect(body.messages).toEqual([{ role: 'user', content: 'Summarize this note.' }]);
	});

	it('buildRequest with an empty-string system prompt behaves as if it were absent (no system field)', () => {
		const params = buildRequest('sk-ant-test-key', 'claude-sonnet-5', 'Summarize this note.', '');

		const body = JSON.parse(params.body as string) as { system?: string };
		expect(body.system).toBeUndefined();
	});
});
