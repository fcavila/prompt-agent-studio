import { extractPromptBody, extractResponseText, isResponseHeadingAmbiguous } from '../src/search/noteParsing';

/**
 * Regression suite for G-04-2 (04-UAT.md Test 4): the Response section
 * boundary must be detected at ANY heading level 1-6 (`# Response` through
 * `###### Response`), anchored on the FIRST marker found — not just
 * `## Response`. A real vault note with an H1 marker followed, further
 * down, by an H2 marker was mis-parsed by the old H2-only regex: it
 * anchored on the SECOND marker and returned three previous responses as
 * part of the "prompt body", which `runPrompt.ts` would then send to the
 * LLM provider (T-04-08, information disclosure).
 *
 * Fixtures carry `RUN`, the heading every 1.0 run left behind: without it a
 * "Response" heading is the user's own text (1.2, defect #5).
 *
 * This module imports nothing from `obsidian`, so no mock is required.
 */

const RUN = '### OpenAI / gpt-5.6-terra — 2026-07-01 10:00';

describe('noteParsing — Response boundary detection (G-04-2)', () => {
	describe('H1-only marker (`# Response`)', () => {
		const raw = `Prompt text above.\n\n# Response\n\n${RUN}\n\nAnswer text below.`;

		it('extractPromptBody returns only the text above the marker', () => {
			expect(extractPromptBody(raw)).toBe('Prompt text above.');
		});

		it('extractResponseText returns only the text below the marker', () => {
			expect(extractResponseText(raw)).toBe(`${RUN}\n\nAnswer text below.`);
		});
	});

	describe('H2-only marker (`## Response`) — existing Phases 3-4 contract, must not regress', () => {
		const raw = `Prompt text above.\n\n## Response\n\n${RUN}\n\nAnswer text below.`;

		it('extractPromptBody returns only the text above the marker', () => {
			expect(extractPromptBody(raw)).toBe('Prompt text above.');
		});

		it('extractResponseText returns only the text below the marker', () => {
			expect(extractResponseText(raw)).toBe(`${RUN}\n\nAnswer text below.`);
		});
	});

	describe('mixed levels: H1 marker followed, further down, by an H2 marker (the real UAT case)', () => {
		const raw =
			`Prompt text above.\n\n# Response\n\nFirst answer (between the two markers).\n\n## Response\n\n${RUN}\n\nSecond answer text.`;

		it('extractPromptBody stops at the FIRST marker (the H1) — nothing between the two markers leaks into the prompt', () => {
			const body = extractPromptBody(raw);
			expect(body).toBe('Prompt text above.');
			expect(body).not.toContain('First answer');
			expect(body).not.toContain('Second answer');
		});

		it('extractResponseText returns everything below the FIRST marker, including the text between the two markers and the second marker line itself', () => {
			const response = extractResponseText(raw);
			expect(response).toContain('First answer (between the two markers).');
			expect(response).toContain('## Response');
			expect(response).toContain('Second answer text.');
		});
	});

	describe('no marker at all', () => {
		const raw = 'Just a plain prompt with no Response section.';

		it('extractPromptBody returns the whole body, trimmed', () => {
			expect(extractPromptBody(raw)).toBe('Just a plain prompt with no Response section.');
		});

		it('extractResponseText returns an empty string', () => {
			expect(extractResponseText(raw)).toBe('');
		});
	});

	describe('heading levels H3 through H6 are all recognized as markers', () => {
		it.each([3, 4, 5, 6])('level H%i', (level) => {
			const marker = `${'#'.repeat(level)} Response`;
			const raw = `Prompt text.\n\n${marker}\n\n${RUN}\n\nAnswer text.`;
			expect(extractPromptBody(raw)).toBe('Prompt text.');
			expect(extractResponseText(raw)).toBe(`${RUN}\n\nAnswer text.`);
		});
	});

	describe('non-marker variations that must NOT be treated as a boundary (the whole body stays the prompt)', () => {
		it('a heading with a suffix (`## Responses`) is not a marker', () => {
			const raw = 'Prompt text.\n\n## Responses\n\nMore text.';
			expect(extractPromptBody(raw)).toBe(raw.trim());
			expect(extractResponseText(raw)).toBe('');
		});

		it('a heading with no space after the `#`s (`##Response`) is not a marker', () => {
			const raw = 'Prompt text.\n\n##Response\n\nMore text.';
			expect(extractPromptBody(raw)).toBe(raw.trim());
			expect(extractResponseText(raw)).toBe('');
		});

		it('the bare word "Response" with no leading `#` is not a marker', () => {
			const raw = 'Prompt text.\n\nResponse\n\nMore text.';
			expect(extractPromptBody(raw)).toBe(raw.trim());
			expect(extractResponseText(raw)).toBe('');
		});

		it('7 or more `#` characters before " Response" is not a marker', () => {
			const raw = 'Prompt text.\n\n####### Response\n\nMore text.';
			expect(extractPromptBody(raw)).toBe(raw.trim());
			expect(extractResponseText(raw)).toBe('');
		});
	});

	describe('a `# Response`-like line inside the frontmatter block is never treated as a marker (new trap introduced by this fix)', () => {
		it('splitRaw removes frontmatter before detection, so a YAML comment line matching the marker pattern is ignored', () => {
			const raw = '---\ntype: prompt\n# Response\n---\n\nJust a plain prompt with no marker in the body.';
			expect(extractPromptBody(raw)).toBe('Just a plain prompt with no marker in the body.');
			expect(extractResponseText(raw)).toBe('');
		});
	});

	describe('1.2 marker', () => {
		it('wins over any heading above it', () => {
			const raw = `Do X.\n\n## Response\n\nJSON only.\n\n<!-- pas:response -->\n## Response\n\n${RUN}\n\nAnswer`;
			expect(extractPromptBody(raw)).toBe('Do X.\n\n## Response\n\nJSON only.');
			expect(extractResponseText(raw)).toBe(`${RUN}\n\nAnswer`);
		});

		it('works with Windows line endings', () => {
			const raw = `---\r\ntype: prompt\r\n---\r\nDo X.\r\n\r\n<!-- pas:response -->\r\n## Response\r\n\r\nAnswer`;
			expect(extractPromptBody(raw)).toBe('Do X.');
			expect(extractResponseText(raw)).toBe('Answer');
		});
	});

	describe('isResponseHeadingAmbiguous', () => {
		it.each([
			['a heading with no recorded run', 'text\n\n# Response\n\nmore', true],
			['a heading with a recorded run', `text\n\n## Response\n\n${RUN}\n\nmore`, false],
			['a marked section', 'text\n\n## Response\n\nmore\n\n<!-- pas:response -->\n## Response', false],
			['no heading', 'text\n\n## Responses\n\nmore', false],
		])('%s', (_name, raw, expected) => {
			expect(isResponseHeadingAmbiguous(raw)).toBe(expected);
		});
	});
});
