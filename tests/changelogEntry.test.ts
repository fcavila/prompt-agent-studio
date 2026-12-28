import { generateAgentBody, parseAgentSections } from '../src/agents/agentAnchors';
import { formatChangelogEntry, insertChangelogEntry } from '../src/agents/changelogEntry';

/** Test-only helper: reads the raw changelog region content (lines between its anchors) of `body`. */
function changelogContentOf(body: string): string {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		throw new Error(`test setup: body did not parse (marker ${parsed.marker}, ${parsed.problem})`);
	}
	const region = parsed.sections.find((section) => section.id === 'changelog');
	if (!region) throw new Error('test setup: changelog region not found');
	return region.content;
}

function regionContent(body: string, id: 'system-prompt' | 'exemplos'): string {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) throw new Error('test setup: body did not parse');
	const region = parsed.sections.find((section) => section.id === id);
	if (!region) throw new Error(`test setup: ${id} region not found`);
	return region.content;
}

describe('formatChangelogEntry (D-15)', () => {
	it('formats a timestamp and multiple change labels exactly per D-15', () => {
		expect(formatChangelogEntry('2026-07-25 14:32', ['System Prompt', 'Property platform'])).toBe(
			'- 2026-07-25 14:32 — System Prompt, Property platform'
		);
	});

	it('formats a single-label entry with no trailing comma or extra whitespace', () => {
		expect(formatChangelogEntry('2026-07-25 14:32', ['System Prompt'])).toBe('- 2026-07-25 14:32 — System Prompt');
	});

	it('always returns a single line, collapsing any \\n or \\r\\n inside a label to a space (WR-03)', () => {
		const result = formatChangelogEntry('2026-07-25 14:32', ['Property multi\nline', 'Property crlf\r\nvalue']);
		expect(result).not.toMatch(/[\r\n]/);
		expect(result).toContain('Property multi line');
		expect(result).toContain('Property crlf value');
	});

	it('produces byte-identical output for clean labels — no regression on the normal path', () => {
		expect(formatChangelogEntry('2026-07-25 14:32', ['System Prompt', 'Property platform'])).toBe(
			'- 2026-07-25 14:32 — System Prompt, Property platform'
		);
	});
});

describe('formatChangelogEntry + insertChangelogEntry anchor-contract invariant (WR-03)', () => {
	it('a label containing a newline followed by the changelog close-anchor text never breaks parseAgentSections()', () => {
		const body = generateAgentBody();
		const hostileLabel = 'Property evil\n<!-- /pas:changelog -->';
		const entry = formatChangelogEntry('2026-07-25 14:32', [hostileLabel]);
		const result = insertChangelogEntry(body, entry);
		const parsed = parseAgentSections(result);
		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			const changelogRegions = parsed.sections.filter((section) => section.id === 'changelog');
			expect(changelogRegions).toHaveLength(1);
		}
	});
});

describe('insertChangelogEntry (D-17, D-18)', () => {
	it('inserts the first entry immediately below the ## Changelog heading, inside the anchored region', () => {
		const body = generateAgentBody();
		const entry = formatChangelogEntry('2026-07-25 14:32', ['System Prompt']);
		const result = insertChangelogEntry(body, entry);
		const content = changelogContentOf(result);
		expect(content).toBe('## Changelog\n\n' + entry + '\n');
	});

	it('leaves the System Prompt and Exemplos regions byte-identical after an insertion', () => {
		const body = generateAgentBody();
		const before = { sp: regionContent(body, 'system-prompt'), ex: regionContent(body, 'exemplos') };
		const result = insertChangelogEntry(body, formatChangelogEntry('2026-07-25 14:32', ['System Prompt']));
		const after = { sp: regionContent(result, 'system-prompt'), ex: regionContent(result, 'exemplos') };
		expect(after).toEqual(before);
	});

	it('inserts a second entry ABOVE the first (newest first) with no extra blank line between them', () => {
		const body = generateAgentBody();
		const entry1 = formatChangelogEntry('2026-07-25 14:32', ['System Prompt']);
		const entry2 = formatChangelogEntry('2026-07-25 15:10', ['Property platform']);
		const afterFirst = insertChangelogEntry(body, entry1);
		const afterSecond = insertChangelogEntry(afterFirst, entry2);
		const content = changelogContentOf(afterSecond);
		expect(content).toBe('## Changelog\n\n' + entry2 + '\n' + entry1 + '\n');
		expect(content).not.toContain('\n\n\n'); // no blank line between the two entries
	});

	it('still inserts into the correct anchored region when the user renamed the visible Changelog heading', () => {
		const body = generateAgentBody().replace('## Changelog', '## Histórico');
		const entry = formatChangelogEntry('2026-07-25 14:32', ['System Prompt']);
		const result = insertChangelogEntry(body, entry);
		const content = changelogContentOf(result);
		expect(content).toBe('## Histórico\n\n' + entry + '\n');
	});

	it('inserting 250 entries in sequence results in exactly 250 entry lines, newest first, none dropped', () => {
		let body = generateAgentBody();
		const entries: string[] = [];
		for (let i = 0; i < 250; i++) {
			const entry = formatChangelogEntry(`2026-07-25 ${String(i).padStart(2, '0')}:00`, [`Property n${i}`]);
			entries.push(entry);
			body = insertChangelogEntry(body, entry);
		}
		const content = changelogContentOf(body);
		const lines = content.split('\n');
		const entryLines = lines.filter((line) => line.startsWith('- '));
		expect(entryLines).toHaveLength(250);
		// Most recently inserted entry is first (newest at the top, D-17).
		expect(entryLines[0]).toBe(entries[249]);
		expect(entryLines[249]).toBe(entries[0]);
	});

	it('throws an Error when the body anchors do not parse (caller is responsible for handling D-08 first)', () => {
		const broken = generateAgentBody().replace('<!-- /pas:changelog -->', '');
		expect(() => insertChangelogEntry(broken, formatChangelogEntry('2026-07-25 14:32', ['System Prompt']))).toThrow(
			Error
		);
	});
});
