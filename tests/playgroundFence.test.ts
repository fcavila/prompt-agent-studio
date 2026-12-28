import {
	PLAYGROUND_FENCE_CLOSE,
	PLAYGROUND_FENCE_OPEN,
	findPlaygroundFence,
	inputCollidesWithFence,
	replaceFenceContent,
} from '../src/playground/playgroundFence';

/**
 * 07-06-PLAN.md Task 1 — the fence-locate/replace battery, mirroring
 * `tests/agentAnchors.test.ts`'s discipline for the `pas:` anchor contract
 * one level deeper: within a single already-isolated playground section's
 * content, never the whole note body.
 */

/** A well-formed playground section content: heading, blank line, empty fence. */
function makeSectionContent(input = ''): string {
	return ['## Playground', '', PLAYGROUND_FENCE_OPEN, input, PLAYGROUND_FENCE_CLOSE].join('\n');
}

describe('findPlaygroundFence', () => {
	it('happy path: a section with exactly one well-formed fence returns success with the open/close line indices', () => {
		const content = makeSectionContent('previous input');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: true, openLine: 2, closeLine: 4 });
	});

	it('missing: a section with no line equal to the open fence returns failure naming "missing"', () => {
		const content = ['## Playground', '', 'no fence here at all'].join('\n');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: false, problem: 'missing' });
	});

	it('duplicate: two or more lines equal to the open fence returns failure naming "duplicate", without picking either', () => {
		const content = [
			'## Playground',
			PLAYGROUND_FENCE_OPEN,
			'first',
			PLAYGROUND_FENCE_CLOSE,
			PLAYGROUND_FENCE_OPEN,
			'second',
			PLAYGROUND_FENCE_CLOSE,
		].join('\n');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: false, problem: 'duplicate' });
	});

	it('unclosed: an open fence with no subsequent close line returns failure naming "unclosed"', () => {
		const content = ['## Playground', '', PLAYGROUND_FENCE_OPEN, 'dangling input'].join('\n');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: false, problem: 'unclosed' });
	});

	it('exact full-line equality: a prose line that merely mentions the fence identifier (not alone on its line) is not counted as a fence — the real fence is still found', () => {
		const content = [
			'## Playground',
			`Note: a line like ${PLAYGROUND_FENCE_OPEN} is just an example mentioned inline here.`,
			PLAYGROUND_FENCE_OPEN,
			'real input',
			PLAYGROUND_FENCE_CLOSE,
		].join('\n');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: true, openLine: 2, closeLine: 4 });
	});

	it('leading/trailing whitespace around a fence marker line still counts as a match after trim()', () => {
		const content = ['## Playground', '', `  ${PLAYGROUND_FENCE_OPEN}  `, 'input', `  ${PLAYGROUND_FENCE_CLOSE}  `].join(
			'\n'
		);
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: true, openLine: 2, closeLine: 4 });
	});

	it('duplicate-close (07-07, T-07-24): one open and TWO OR MORE candidate close lines refuses naming "duplicate-close", picking neither', () => {
		const content = [
			'## Playground',
			PLAYGROUND_FENCE_OPEN,
			'first candidate close below',
			PLAYGROUND_FENCE_CLOSE,
			'more content',
			PLAYGROUND_FENCE_CLOSE,
		].join('\n');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: false, problem: 'duplicate-close' });
	});

	it('07-VERIFICATION.md CR-01 reproduction: a single open fence plus a user-input line that is an isolated ``` before the real close is refused, NOT silently pointed at the wrong close', () => {
		const content = [
			'## Playground',
			'',
			PLAYGROUND_FENCE_OPEN, // openLine: 2
			'Here is a code example:',
			PLAYGROUND_FENCE_CLOSE, // the false close the old first-occurrence code picked (closeLine: 4)
			'more text after the pasted snippet',
			PLAYGROUND_FENCE_CLOSE, // the real close
		].join('\n');
		const result = findPlaygroundFence(content);
		expect(result).toEqual({ ok: false, problem: 'duplicate-close' });
		expect(result).not.toEqual({ ok: true, openLine: 2, closeLine: 4 });
	});
});

describe('inputCollidesWithFence', () => {
	it('returns true for an input whose line is just the closing delimiter alone', () => {
		expect(inputCollidesWithFence('some text\n```\nmore text')).toBe(true);
	});

	it('returns true for an input containing a line equal to the fence\'s own open line', () => {
		expect(inputCollidesWithFence(`intro\n${PLAYGROUND_FENCE_OPEN}\noutro`)).toBe(true);
	});

	it('returns true for a code-block opening with a language qualifier', () => {
		expect(inputCollidesWithFence('```python\nprint("hi")\n```')).toBe(true);
	});

	it('returns false for ordinary prose text', () => {
		expect(inputCollidesWithFence('just a normal test input with no code fences at all')).toBe(false);
	});

	it('returns false for inline backticks in the middle of a sentence', () => {
		expect(inputCollidesWithFence('use `npm install` to set it up')).toBe(false);
	});

	it('returns false for an empty string', () => {
		expect(inputCollidesWithFence('')).toBe(false);
	});
});

describe('replaceFenceContent', () => {
	it('replaces only the lines strictly between the fence markers, preserving the heading and any text before/after the fence byte-for-byte', () => {
		const content = ['## Playground', 'Some note text above the fence.', PLAYGROUND_FENCE_OPEN, 'old input', PLAYGROUND_FENCE_CLOSE, 'Trailing text after.'].join('\n');
		const result = replaceFenceContent(content, 'new input');
		expect(result).toBe(
			['## Playground', 'Some note text above the fence.', PLAYGROUND_FENCE_OPEN, 'new input', PLAYGROUND_FENCE_CLOSE, 'Trailing text after.'].join('\n')
		);
	});

	it('replacing with an empty string leaves the fence empty (no line between the markers) and still well-formed', () => {
		const content = makeSectionContent('old input');
		const result = replaceFenceContent(content, '');
		expect(result).toBe(['## Playground', '', PLAYGROUND_FENCE_OPEN, PLAYGROUND_FENCE_CLOSE].join('\n'));
		expect(findPlaygroundFence(result)).toMatchObject({ ok: true });
	});

	it('replacing with a multi-line string preserves the line breaks inside the fence', () => {
		const content = makeSectionContent('old input');
		const result = replaceFenceContent(content, 'line one\nline two\nline three');
		expect(result).toBe(
			['## Playground', '', PLAYGROUND_FENCE_OPEN, 'line one', 'line two', 'line three', PLAYGROUND_FENCE_CLOSE].join(
				'\n'
			)
		);
	});

	it('throws naming the problem when the fence is missing, duplicated, or unclosed — never repairs by inference', () => {
		expect(() => replaceFenceContent(['## Playground', 'no fence'].join('\n'), 'x')).toThrow(/missing/);
		expect(() =>
			replaceFenceContent(
				['## Playground', PLAYGROUND_FENCE_OPEN, 'a', PLAYGROUND_FENCE_CLOSE, PLAYGROUND_FENCE_OPEN, 'b', PLAYGROUND_FENCE_CLOSE].join(
					'\n'
				),
				'x'
			)
		).toThrow(/duplicate/);
		expect(() => replaceFenceContent(['## Playground', PLAYGROUND_FENCE_OPEN, 'dangling'].join('\n'), 'x')).toThrow(
			/unclosed/
		);
	});

	it('throws naming "duplicate-close" when the fence has two or more candidate close lines — never repairs by inference', () => {
		expect(() =>
			replaceFenceContent(
				[
					'## Playground',
					PLAYGROUND_FENCE_OPEN,
					'first candidate close below',
					PLAYGROUND_FENCE_CLOSE,
					'more content',
					PLAYGROUND_FENCE_CLOSE,
				].join('\n'),
				'x'
			)
		).toThrow(/duplicate-close/);
	});
});
