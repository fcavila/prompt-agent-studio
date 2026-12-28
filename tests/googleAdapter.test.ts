import { buildRequest, parseResponse } from '../src/providers/google';

describe('Google adapter', () => {
	it('buildRequest posts to the generateContent endpoint with the key in a header, never in the URL', () => {
		const params = buildRequest('goog-test-key', 'gemini-2.5-flash', 'Summarize this note.');

		expect(params.url).toBe(
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
		);
		expect(params.method).toBe('POST');
		expect(params.contentType).toBe('application/json');
		expect(params.headers).toEqual({ 'x-goog-api-key': 'goog-test-key' });
		expect(params.throw).toBe(false);

		const body = JSON.parse(params.body as string) as {
			contents: Array<{ role: string; parts: Array<{ text: string }> }>;
		};
		expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Summarize this note.' }] }]);
	});

	it('parseResponse extracts the reply text from a fixture success body', () => {
		const fixture = { candidates: [{ content: { parts: [{ text: 'Hello from Google.' }] } }] };
		expect(parseResponse(fixture)).toMatchObject({ text: 'Hello from Google.', truncated: false });
	});

	it('parseResponse throws a readable error (not a raw TypeError) when candidates is missing (safety-block)', () => {
		expect(() => parseResponse({})).toThrow('Google returned no content (possibly blocked by safety filters).');
	});

	it('parseResponse throws a readable error when candidates is an empty array (safety-block)', () => {
		expect(() => parseResponse({ candidates: [] })).toThrow(
			'Google returned no content (possibly blocked by safety filters).'
		);
	});

	it('parseResponse flags a reply cut at MAX_TOKENS, and explains one with no text at all', () => {
		const cut = { candidates: [{ content: { parts: [{ text: 'Hel' }] }, finishReason: 'MAX_TOKENS' }] };
		expect(parseResponse(cut).truncated).toBe(true);
		expect(() => parseResponse({ candidates: [{ finishReason: 'MAX_TOKENS' }] })).toThrow(
			'Google used the whole token limit'
		);
	});

	// D-13 (07-03-PLAN.md Task 2): buildRequest() gains a 4th optional
	// systemPrompt param, mapped to the top-level systemInstruction field —
	// a Content OBJECT with parts, never a plain string.
	it('buildRequest with a system prompt sets systemInstruction as a Content object with parts, sibling to contents', () => {
		const params = buildRequest('goog-test-key', 'gemini-2.5-flash', 'Summarize this note.', 'You are a helpful agent.');

		const body = JSON.parse(params.body as string) as {
			systemInstruction?: { parts: Array<{ text: string }> };
			contents: Array<{ role: string; parts: Array<{ text: string }> }>;
		};
		expect(typeof body.systemInstruction).toBe('object');
		expect(body.systemInstruction?.parts[0]?.text).toBe('You are a helpful agent.');
		expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Summarize this note.' }] }]);
	});

	it('buildRequest with an empty-string system prompt behaves as if it were absent (no systemInstruction field)', () => {
		const params = buildRequest('goog-test-key', 'gemini-2.5-flash', 'Summarize this note.', '');

		const body = JSON.parse(params.body as string) as { systemInstruction?: unknown };
		expect(body.systemInstruction).toBeUndefined();
	});

	it('buildRequest with three arguments produces a body with no systemInstruction property', () => {
		const params = buildRequest('goog-test-key', 'gemini-2.5-flash', 'Summarize this note.');

		const body = JSON.parse(params.body as string) as { systemInstruction?: unknown };
		expect(body.systemInstruction).toBeUndefined();
	});
});
