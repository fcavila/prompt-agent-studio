import { parseQuery } from '../src/search/parseQuery';

/**
 * parseQuery is pure logic — no Obsidian mock needed (same treatment as
 * src/storage/slugify.ts's own test file). Covers every case in the plan's
 * <behavior> block (04-03-PLAN.md Task 1) plus the case-insensitive edge.
 */

describe('parseQuery', () => {
	it('parses an empty string into empty tags/category and empty text', () => {
		expect(parseQuery('')).toEqual({ tags: [], category: undefined, text: '' });
	});

	it('parses plain text with no prefixes as free text only', () => {
		expect(parseQuery('hello world')).toEqual({ tags: [], category: undefined, text: 'hello world' });
	});

	it('extracts a single #tag prefix', () => {
		expect(parseQuery('#foo')).toEqual({ tags: ['foo'], category: undefined, text: '' });
	});

	it('extracts multiple #tag prefixes in lowercase, alongside remaining free text', () => {
		expect(parseQuery('#Foo #Bar baz')).toEqual({ tags: ['foo', 'bar'], category: undefined, text: 'baz' });
	});

	it('extracts a cat:Name prefix in lowercase, alongside remaining free text', () => {
		expect(parseQuery('cat:Geral resumo')).toEqual({ tags: [], category: 'geral', text: 'resumo' });
	});

	it('combines a #tag prefix, a cat:Name prefix, and free text in one query', () => {
		expect(parseQuery('#foo cat:Bar hello')).toEqual({ tags: ['foo'], category: 'bar', text: 'hello' });
	});

	it('collapses/trims extra whitespace left behind after prefix removal', () => {
		expect(parseQuery('  #foo   cat:Bar   hello world  ')).toEqual({
			tags: ['foo'],
			category: 'bar',
			text: 'hello world',
		});
	});

	it('is case-insensitive for the cat: prefix keyword itself', () => {
		expect(parseQuery('CAT:Geral resumo')).toEqual({ tags: [], category: 'geral', text: 'resumo' });
	});

	it('never executes/evaluates the raw query — a query containing regex metacharacters is treated as plain text', () => {
		expect(parseQuery('$(rm -rf /) .* [a-z]')).toEqual({
			tags: [],
			category: undefined,
			text: '$(rm -rf /) .* [a-z]',
		});
	});
});
