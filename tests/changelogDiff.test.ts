import { generateAgentBody, parseAgentSections, replaceSectionContent } from '../src/agents/agentAnchors';
import type { AgentSectionId, AgentSectionRegion } from '../src/agents/agentAnchors';
import { buildComparableSnapshot, diffSnapshots } from '../src/agents/changelogDiff';
import type { ComparableSnapshot } from '../src/agents/changelogDiff';

/** Test-only helper: parses `body` and converts the section array into the Record shape `buildComparableSnapshot` expects. */
function sectionsRecord(body: string): Record<AgentSectionId, AgentSectionRegion> {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		throw new Error(`test setup: body did not parse (marker ${parsed.marker}, ${parsed.problem})`);
	}
	const record = {} as Record<AgentSectionId, AgentSectionRegion>;
	for (const section of parsed.sections) {
		record[section.id] = section;
	}
	return record;
}

function snapshotFor(frontmatter: Record<string, unknown>, body: string): ComparableSnapshot {
	return buildComparableSnapshot(frontmatter, body, sectionsRecord(body));
}

describe('changelogDiff (D-11 layer 2, D-12, D-15)', () => {
	it('returns [] when two snapshots are built from identical content', () => {
		const fm = { platform: 'claude-code', tags: [] };
		const body = generateAgentBody();
		expect(diffSnapshots(snapshotFor(fm, body), snapshotFor({ ...fm }, body))).toEqual([]);
	});

	it("returns ['System Prompt'] when only the System Prompt text changes", () => {
		const fm = { platform: 'claude-code' };
		const body1 = generateAgentBody();
		const body2 = replaceSectionContent(body1, 'system-prompt', '## System Prompt\n\nHello world');
		expect(diffSnapshots(snapshotFor(fm, body1), snapshotFor(fm, body2))).toEqual(['System Prompt']);
	});

	it("returns ['Exemplos'] when only the Exemplos text changes", () => {
		const fm = { platform: 'claude-code' };
		const body1 = generateAgentBody();
		const body2 = replaceSectionContent(body1, 'exemplos', '## Exemplos\n\nInput -> Output');
		expect(diffSnapshots(snapshotFor(fm, body1), snapshotFor(fm, body2))).toEqual(['Exemplos']);
	});

	it('returns [] when only the changelog region content changes (excluded by construction, D-12)', () => {
		const fm = { platform: 'claude-code' };
		const body1 = generateAgentBody();
		const body2 = replaceSectionContent(body1, 'changelog', '## Changelog\n\n- 2026-07-25 14:32 — System Prompt');
		expect(diffSnapshots(snapshotFor(fm, body1), snapshotFor(fm, body2))).toEqual([]);
	});

	it("returns [] when only the 'updated' Property changes (excluded by construction, D-12/D-16)", () => {
		const body = generateAgentBody();
		const fm1 = { platform: 'claude-code', updated: '2026-07-25' };
		const fm2 = { platform: 'claude-code', updated: '2026-07-26' };
		expect(diffSnapshots(snapshotFor(fm1, body), snapshotFor(fm2, body))).toEqual([]);
	});

	it("returns ['Property platform'] when platform changes from claude-code to custom-gpt", () => {
		const body = generateAgentBody();
		const fm1 = { platform: 'claude-code' };
		const fm2 = { platform: 'custom-gpt' };
		expect(diffSnapshots(snapshotFor(fm1, body), snapshotFor(fm2, body))).toEqual(['Property platform']);
	});

	it("returns ['Property tags'] when tags goes from [] to ['revisao'] (serialized comparison, not reference identity)", () => {
		const body = generateAgentBody();
		const fm1 = { tags: [] as string[] };
		const fm2 = { tags: ['revisao'] };
		expect(diffSnapshots(snapshotFor(fm1, body), snapshotFor(fm2, body))).toEqual(['Property tags']);
	});

	it("returns ['Property <key>'] when a new Property appears", () => {
		const body = generateAgentBody();
		const fm1 = { platform: 'claude-code' };
		const fm2 = { platform: 'claude-code', descricao: 'a description' };
		expect(diffSnapshots(snapshotFor(fm1, body), snapshotFor(fm2, body))).toEqual(['Property descricao']);
	});

	it("returns ['Property <key>'] when a Property disappears", () => {
		const body = generateAgentBody();
		const fm1 = { platform: 'claude-code', descricao: 'a description' };
		const fm2 = { platform: 'claude-code' };
		expect(diffSnapshots(snapshotFor(fm1, body), snapshotFor(fm2, body))).toEqual(['Property descricao']);
	});

	it('orders combined changes as body sections first (document order), then Properties sorted lexicographically by key', () => {
		const body1 = generateAgentBody();
		const body2 = replaceSectionContent(body1, 'system-prompt', '## System Prompt\n\nNew content');
		const fm1 = { tags: [] as string[], platform: 'claude-code' };
		const fm2 = { platform: 'custom-gpt', tags: ['revisao'] };
		expect(diffSnapshots(snapshotFor(fm1, body1), snapshotFor(fm2, body2))).toEqual([
			'System Prompt',
			'Property platform',
			'Property tags',
		]);
	});

	it('is deterministic and independent of frontmatter key insertion order', () => {
		const body = generateAgentBody();
		const fmPrevA = { tags: [] as string[], platform: 'claude-code' };
		const fmNextA = { platform: 'custom-gpt', tags: ['revisao'] };
		const fmPrevB = { platform: 'claude-code', tags: [] as string[] };
		const fmNextB = { tags: ['revisao'], platform: 'custom-gpt' };

		const resultA = diffSnapshots(snapshotFor(fmPrevA, body), snapshotFor(fmNextA, body));
		const resultB = diffSnapshots(snapshotFor(fmPrevB, body), snapshotFor(fmNextB, body));

		expect(resultA).toEqual(resultB);
		expect(resultA).toEqual(['Property platform', 'Property tags']);
	});

	it("returns ['Outros trechos do corpo'] when text typed BEFORE the first anchor changes", () => {
		const fm = { platform: 'claude-code' };
		const body1 = 'Some intro text the user typed before the first anchor.\n' + generateAgentBody();
		const body2 = 'A different intro the user typed before the first anchor.\n' + generateAgentBody();
		expect(diffSnapshots(snapshotFor(fm, body1), snapshotFor(fm, body2))).toEqual(['Outros trechos do corpo']);
	});
});
