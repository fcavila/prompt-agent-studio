import { buildRequest, parseResponse } from '../src/providers/openai';

const bodyOf = (params: ReturnType<typeof buildRequest>) =>
	JSON.parse(params.body as string) as Record<string, unknown>;

describe('OpenAI adapter (Responses API)', () => {
	it('buildRequest posts the prompt as input, with a Bearer header, and asks OpenAI not to store it', () => {
		const params = buildRequest('sk-test-key', 'gpt-6-luna', 'Summarize this note.');

		expect(params.url).toBe('https://api.openai.com/v1/responses');
		expect(params.method).toBe('POST');
		expect(params.contentType).toBe('application/json');
		expect(params.headers?.Authorization).toBe('Bearer sk-test-key');
		expect(params.throw).toBe(false);
		expect(bodyOf(params)).toEqual({ model: 'gpt-6-luna', input: 'Summarize this note.', store: false });
	});

	it('buildRequest sends a system prompt as instructions, and omits an empty one', () => {
		expect(bodyOf(buildRequest('k', 'm', 'p', 'You are helpful.')).instructions).toBe('You are helpful.');
		expect(bodyOf(buildRequest('k', 'm', 'p', ''))).not.toHaveProperty('instructions');
	});

	it('parseResponse joins every text part, skips reasoning items, and reports usage', () => {
		const reply = parseResponse({
			status: 'completed',
			output: [
				{ type: 'reasoning', content: [{ type: 'reasoning_text', text: 'hmm' }] },
				{ type: 'message', content: [{ type: 'output_text', text: 'Hello ' }, { type: 'output_text', text: 'you.' }] },
			],
			usage: { input_tokens: 3, output_tokens: 5 },
		});
		expect(reply).toEqual({ text: 'Hello you.', truncated: false, usage: { inputTokens: 3, outputTokens: 5 } });
	});

	it('parseResponse returns a refusal as the answer', () => {
		expect(
			parseResponse({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'I cannot.' }] }] }).text
		).toBe('I cannot.');
	});

	it.each([
		['an empty body', {}, 'OpenAI response contained no text.'],
		[
			'a filtered reply',
			{ status: 'incomplete', incomplete_details: { reason: 'content_filter' } },
			'OpenAI response contained no text (reason: content_filter).',
		],
		[
			'a limit spent on reasoning',
			{ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
			'OpenAI used the whole token limit',
		],
	])('parseResponse throws a readable error for %s', (_name, body, message) => {
		expect(() => parseResponse(body)).toThrow(message);
	});
});
