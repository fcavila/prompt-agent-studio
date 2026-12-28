import { slugify } from '../src/storage/slugify';

describe('slugify', () => {
	it('strips accents, lowercases, and collapses whitespace into hyphens', () => {
		expect(slugify('Resumo de Reunião')).toBe('resumo-de-reuniao');
	});

	it('removes filename-invalid characters', () => {
		expect(slugify('a\\b/c:d*e?f"g<h>i|j#k^l[m]n')).toBe('abcdefghijklmn');
	});

	it('collapses repeated whitespace/hyphens and trims edge hyphens', () => {
		expect(slugify('  a   b - - c  ')).toBe('a-b-c');
	});

	it('strips ".." segments so a traversal title cannot escape the target folder', () => {
		const slug = slugify('../../etc/passwd');
		expect(slug).not.toContain('..');
		expect(slug.startsWith('/')).toBe(false);
	});

	it('strips a leading path separator so a traversal title has no leading separator', () => {
		const slug = slugify('/etc/passwd');
		expect(slug).not.toContain('..');
		expect(slug.startsWith('/')).toBe(false);
		expect(slug.startsWith('\\')).toBe(false);
	});

	it('does not reassemble ".." from two lone dots separated by a single invalid character (WR-02 regression)', () => {
		expect(slugify('.\\.')).not.toContain('..');
		expect(slugify('a.\\.b')).not.toContain('..');
	});
});
