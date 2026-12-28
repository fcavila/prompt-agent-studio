import { detectVariables, substituteVariables } from '../src/prompts/variables';

/**
 * `src/prompts/variables.ts` is pure logic — no Obsidian mock needed (same
 * treatment as `tests/parseQuery.test.ts`). Covers every case in
 * 05-01-PLAN.md Task 1's `<behavior>` block, one `it()` per case, plus the
 * ReDoS regression required by T-05-01.
 */

describe('detectVariables', () => {
	it('returns an empty array for an empty string', () => {
		expect(detectVariables('')).toEqual([]);
	});

	it('detects a single variable', () => {
		expect(detectVariables('Olá {{cliente}}')).toEqual(['cliente']);
	});

	it('dedups a repeated variable by name (D-02)', () => {
		expect(detectVariables('{{cliente}} e {{cliente}} de novo')).toEqual(['cliente']);
	});

	it('preserves first-occurrence order — a later repeat never reorders the list', () => {
		expect(detectVariables('{{b}} depois {{a}} depois {{b}}')).toEqual(['b', 'a']);
	});

	it('trims the captured name — spaces inside the braces are valid (D-03)', () => {
		expect(detectVariables('{{ nome do cliente }}')).toEqual(['nome do cliente']);
	});

	it('discards a name that is empty after trimming — literal, not a variable (D-03)', () => {
		expect(detectVariables('{{ }}')).toEqual([]);
	});

	it('ignores an unclosed {{ — literal, not a variable (D-03)', () => {
		expect(detectVariables('{{não-fechado')).toEqual([]);
	});

	it('resolves triple-brace input deterministically without the inner match consuming the outer braces', () => {
		expect(detectVariables('{{{x}}}')).toEqual(['{x']);
	});

	it('detects two different adjacent placeholders independently', () => {
		expect(detectVariables('{{a}}{{b}}')).toEqual(['a', 'b']);
	});

	it('does not case-fold — {{Cliente}} and {{cliente}} are different variables', () => {
		expect(detectVariables('{{Cliente}} {{cliente}}')).toEqual(['Cliente', 'cliente']);
	});

	it('does not apply Unicode normalization to non-ASCII names', () => {
		const result = detectVariables('{{café}} {{café}}');
		// Both occurrences here use the SAME normalization form (this is a plain
		// literal string), so they must dedup to one name — this test locks the
		// happy-path baseline the "no normalization" contract is measured against.
		expect(result).toEqual(['café']);
	});

	it('regression: a long run of unmatched { characters resolves well under 1 second (T-05-01 ReDoS backstop)', () => {
		const adversarial = '{'.repeat(20000);
		const start = Date.now();
		const result = detectVariables(adversarial);
		const elapsed = Date.now() - start;
		expect(elapsed).toBeLessThan(1000);
		expect(result).toEqual([]);
	});
});

describe('substituteVariables', () => {
	it('substitutes a single filled variable', () => {
		expect(substituteVariables('Olá {{n}}', new Map([['n', 'Ana']]))).toBe('Olá Ana');
	});

	it('substitutes an unfilled variable with the empty string (D-12)', () => {
		expect(substituteVariables('Olá {{n}}', new Map())).toBe('Olá ');
	});

	it('preserves a whitespace-only value exactly as typed, without trimming it', () => {
		expect(substituteVariables('Olá {{n}}', new Map([['n', '   ']]))).toBe('Olá    ');
	});

	it('does not re-substitute a value that itself contains {{...}}-shaped text (single-pass guarantee)', () => {
		expect(
			substituteVariables(
				'{{a}} {{b}}',
				new Map([
					['a', '{{b}}'],
					['b', 'X'],
				])
			)
		).toBe('{{b}} X');
	});

	it('substitutes two adjacent different placeholders independently', () => {
		expect(
			substituteVariables(
				'{{a}}{{b}}',
				new Map([
					['a', '1'],
					['b', '2'],
				])
			)
		).toBe('12');
	});

	it('returns the same string byte-identical when there are no variables', () => {
		expect(substituteVariables('texto sem variáveis', new Map())).toBe('texto sem variáveis');
	});

	it('leaves a non-matching {{ }} literal in the output (D-03)', () => {
		expect(substituteVariables('{{ }} fica', new Map())).toBe('{{ }} fica');
	});

	it('passes non-ASCII content through unchanged', () => {
		expect(substituteVariables('{{n}}', new Map([['n', 'café 😀 日本語']]))).toBe('café 😀 日本語');
	});
});
