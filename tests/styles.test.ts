import * as fs from 'fs';
import * as path from 'path';

// Same "validate a non-TypeScript artifact by reading it from disk" precedent
// as tests/exampleBase.test.ts, applied to styles.css instead of a generated
// string. Jest runs with cwd at the repo root, so process.cwd() is used
// rather than __dirname (fragile under this project's ESM config).
const stylesPath = path.join(process.cwd(), 'styles.css');
const rawCss = fs.readFileSync(stylesPath, 'utf-8');

// Strip CSS comments BEFORE any assertion — otherwise an explanatory comment
// inside the file itself could satisfy (or defeat) a check meant to guard
// the actual rules, which is exactly the false-positive this test exists to
// prevent (T-04-16).
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

describe('styles.css', () => {
	it('never selects .suggestion-item without the .prompt-search-modal scope prefix (T-04-16)', () => {
		// `[^{}]` matches newlines too, so a selector block spanning multiple
		// lines (e.g. the hover/is-selected pair) is captured whole rather than
		// truncated at the first line break.
		const selectorBlocks = css.match(/[^{}]+(?=\{)/g) ?? [];
		let suggestionItemOccurrences = 0;
		for (const block of selectorBlocks) {
			for (const selector of block.split(',')) {
				if (selector.includes('suggestion-item')) {
					suggestionItemOccurrences += 1;
					expect(selector).toMatch(/\.prompt-search-modal[\s\S]*suggestion-item/);
				}
			}
		}
		// Non-vacuous: fail if the scoping rules were deleted entirely rather
		// than pass by accident on an empty match set.
		expect(suggestionItemOccurrences).toBeGreaterThan(0);
	});

	it.each([
		'prompt-search-row',
		'prompt-search-title',
		'prompt-search-meta',
		'prompt-search-actions',
		'prompt-search-action',
		'prompt-search-empty',
		'prompt-search-clear',
	])('declares at least one rule for .%s', (className) => {
		const pattern = new RegExp(`\\.${className}\\b[^{]*\\{`);
		expect(css).toMatch(pattern);
	});

	it('declares a :focus-visible rule for the action button with an outline', () => {
		const matches = [...css.matchAll(/\.prompt-search-action:focus-visible[^{]*\{([^}]*)\}/g)];
		expect(matches.length).toBeGreaterThan(0);
		expect(matches.some((match) => /outline\s*:/.test(match[1] ?? ''))).toBe(true);
	});
});

// Phase 5, Plan 05-04 — VariableFillModal (T-05-07 scoping, T-05-03 plain-text
// rendering discipline). Mirrors the .prompt-search-modal precedent above.
describe('styles.css — .variable-fill-modal (Phase 5)', () => {
	it('never selects .setting-item without the .variable-fill-modal scope prefix (T-05-07)', () => {
		const selectorBlocks = css.match(/[^{}]+(?=\{)/g) ?? [];
		let settingItemOccurrences = 0;
		for (const block of selectorBlocks) {
			for (const selector of block.split(',')) {
				if (selector.includes('setting-item')) {
					settingItemOccurrences += 1;
					expect(selector).toMatch(/\.variable-fill-modal[\s\S]*setting-item/);
				}
			}
		}
		// Non-vacuous: fail if the scoping rules were deleted entirely rather
		// than pass by accident on an empty match set.
		expect(settingItemOccurrences).toBeGreaterThan(0);
	});

	it.each(['variable-fill-modal', 'variable-fill-fields', 'variable-fill-preview', 'variable-fill-empty'])(
		'declares at least one rule for .%s',
		(className) => {
			const pattern = new RegExp(`\\.${className}\\b[^{]*\\{`);
			expect(css).toMatch(pattern);
		}
	);

	it('scrollable fields/preview containers declare max-height and overflow-y, and the preview panel wraps long text', () => {
		const fieldsMatch = css.match(/\.variable-fill-fields[^{]*\{([^}]*)\}/);
		expect(fieldsMatch).not.toBeNull();
		expect(fieldsMatch?.[1] ?? '').toMatch(/max-height\s*:/);
		expect(fieldsMatch?.[1] ?? '').toMatch(/overflow-y\s*:/);

		const previewMatch = css.match(/\.variable-fill-preview[^{]*\{([^}]*)\}/);
		expect(previewMatch).not.toBeNull();
		const previewBody = previewMatch?.[1] ?? '';
		expect(previewBody).toMatch(/max-height\s*:/);
		expect(previewBody).toMatch(/overflow-y\s*:/);
		expect(previewBody).toMatch(/white-space\s*:\s*pre-wrap/);
		expect(previewBody).toMatch(/word-break\s*:\s*break-word/);
	});

	it('declares a :focus-visible rule scoped to .variable-fill-modal with an outline', () => {
		const matches = [...css.matchAll(/\.variable-fill-modal[^{]*:focus-visible[^{]*\{([^}]*)\}/g)];
		expect(matches.length).toBeGreaterThan(0);
		expect(matches.some((match) => /outline\s*:/.test(match[1] ?? ''))).toBe(true);
	});

	it('uses only var(--...) tokens for color/background-color/font-size/font-weight inside .variable-fill-modal blocks, never a hardcoded hex color', () => {
		const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
			(selector ?? '').includes('.variable-fill-modal')
		);
		expect(blocks.length).toBeGreaterThan(0);
		for (const [, , body] of blocks) {
			const declarations = (body ?? '').match(/(color|background-color|font-size|font-weight)\s*:\s*[^;]+/g) ?? [];
			for (const declaration of declarations) {
				expect(declaration).toMatch(/var\(--/);
			}
			expect(body ?? '').not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		}
	});

	it('VariableFillModal.ts never assigns HTML content (T-05-03) — reused text-only-rendering discipline', () => {
		const modalPath = path.join(process.cwd(), 'src', 'commands', 'VariableFillModal.ts');
		const modalSource = fs.readFileSync(modalPath, 'utf-8');
		// Not stripped of comments here (unlike `css` above) — the assertion
		// must hold for the whole file, including any explanatory comments.
		expect(modalSource).not.toContain('innerHTML');
		expect(modalSource).not.toContain('outerHTML');
	});
});

// Phase 7, Plan 07-05 — PlaygroundWidget (T-07-17 scoping, T-07-19 token-only
// color/typography, T-07-18 response-area overflow). Mirrors the
// .prompt-search-modal / .variable-fill-modal precedents above.
describe('styles.css — .pas-playground (Phase 7)', () => {
	it('never selects any pas-playground-* class without the .pas-playground scope prefix (T-07-17)', () => {
		const selectorBlocks = css.match(/[^{}]+(?=\{)/g) ?? [];
		let playgroundOccurrences = 0;
		for (const block of selectorBlocks) {
			for (const selector of block.split(',')) {
				if (selector.includes('pas-playground')) {
					playgroundOccurrences += 1;
					expect(selector).toMatch(/\.pas-playground\b/);
				}
			}
		}
		// Non-vacuous: fail if the scoping rules were deleted entirely rather
		// than pass by accident on an empty match set.
		expect(playgroundOccurrences).toBeGreaterThan(0);
	});

	it.each([
		'pas-playground',
		'pas-playground-input',
		'pas-playground-actions',
		'pas-playground-response',
		'pas-playground-status',
		'pas-playground-error',
		'pas-playground-empty',
	])('declares at least one rule for .%s', (className) => {
		const pattern = new RegExp(`\\.${className}\\b[^{]*\\{`);
		expect(css).toMatch(pattern);
	});

	it('uses only var(--...) tokens for color/background-color/font-size/font-weight inside .pas-playground blocks, never a hardcoded hex color (T-07-19)', () => {
		const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
			(selector ?? '').includes('.pas-playground')
		);
		expect(blocks.length).toBeGreaterThan(0);
		for (const [, , body] of blocks) {
			const declarations = (body ?? '').match(/(color|background-color|font-size|font-weight)\s*:\s*[^;]+/g) ?? [];
			for (const declaration of declarations) {
				expect(declaration).toMatch(/var\(--/);
			}
			expect(body ?? '').not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		}
	});

	it('declares a :focus-visible rule scoped to .pas-playground with an outline', () => {
		const matches = [...css.matchAll(/\.pas-playground[^{]*:focus-visible[^{]*\{([^}]*)\}/g)];
		expect(matches.length).toBeGreaterThan(0);
		expect(matches.some((match) => /outline\s*:/.test(match[1] ?? ''))).toBe(true);
	});

	it('the response area declares word-break and an aggressive long-word wrap (T-07-18/UI-SPEC #29)', () => {
		const responseMatch = css.match(/\.pas-playground \.pas-playground-response[^{]*\{([^}]*)\}/);
		expect(responseMatch).not.toBeNull();
		const responseBody = responseMatch?.[1] ?? '';
		expect(responseBody).toMatch(/word-break\s*:\s*break-word/);
		expect(responseBody).toMatch(/overflow-wrap\s*:\s*anywhere/);
	});

	it('the input textarea declares vertical-only resize (UI-SPEC #13)', () => {
		const inputMatch = css.match(/\.pas-playground \.pas-playground-input[^{]*\{([^}]*)\}/);
		expect(inputMatch).not.toBeNull();
		expect(inputMatch?.[1] ?? '').toMatch(/resize\s*:\s*vertical/);
	});

	// [04-07]: a test that only reads the source file proves the rule exists,
	// not that Obsidian loads it — tests/styles.test.ts stayed green the whole
	// time this plugin loaded zero CSS on a cold start. Real-Obsidian visual
	// confirmation remains a UAT item (07-05-PLAN.md's <human-check>).
	it('PlaygroundWidget.ts never assigns raw HTML content — reused text-only-rendering discipline', () => {
		const widgetPath = path.join(process.cwd(), 'src', 'playground', 'PlaygroundWidget.ts');
		const widgetSource = fs.readFileSync(widgetPath, 'utf-8');
		expect(widgetSource).not.toContain('innerHTML');
		expect(widgetSource).not.toContain('outerHTML');
	});
});

// Phase 8, Plan 08-03 — .studio-sync-folder-status (D-04 in-place validation
// status line for the Claude Code agents folder field). Mirrors the
// .prompt-search-modal / .variable-fill-modal / .pas-playground precedents:
// every selector must carry the scope prefix, and no literal color value.
describe('styles.css — .studio-sync-folder-status (Phase 8)', () => {
	it('every selector in the block begins with .studio-sync-folder-status', () => {
		const selectorBlocks = css.match(/[^{}]+(?=\{)/g) ?? [];
		let occurrences = 0;
		for (const block of selectorBlocks) {
			for (const selector of block.split(',')) {
				if (selector.includes('studio-sync-folder-status')) {
					occurrences += 1;
					expect(selector.trim()).toMatch(/^\.studio-sync-folder-status/);
				}
			}
		}
		// Non-vacuous: fail if the rules were deleted entirely rather than pass
		// by accident on an empty match set.
		expect(occurrences).toBeGreaterThan(0);
	});

	it('declares at least one rule for .studio-sync-folder-status and .studio-sync-folder-status.is-error', () => {
		expect(css).toMatch(/\.studio-sync-folder-status\s*\{/);
		expect(css).toMatch(/\.studio-sync-folder-status\.is-error\s*\{/);
	});

	it('uses only var(--...) tokens for color/background-color/font-size/font-weight inside the block, never a hardcoded hex color', () => {
		const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
			(selector ?? '').includes('.studio-sync-folder-status')
		);
		expect(blocks.length).toBeGreaterThan(0);
		for (const [, , body] of blocks) {
			const declarations = (body ?? '').match(/(color|background-color|font-size|font-weight)\s*:\s*[^;]+/g) ?? [];
			for (const declaration of declarations) {
				expect(declaration).toMatch(/var\(--/);
			}
			expect(body ?? '').not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		}
	});
});
