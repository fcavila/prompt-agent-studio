import {
	AGENT_SECTION_HEADINGS,
	AGENT_SECTION_IDS,
	OPTIONAL_AGENT_SECTION_IDS,
	REQUIRED_AGENT_SECTION_IDS,
	appendPlaygroundSection,
	appendReferenceNoticeSection,
	bodyHasAnyAgentAnchor,
	closeAnchor,
	generateAgentBody,
	generatePlaygroundSectionContent,
	generateReferenceNoticeSectionContent,
	openAnchor,
	parseAgentSections,
	replaceSectionContent,
} from '../src/agents/agentAnchors';
import { PLAYGROUND_FENCE_CLOSE, PLAYGROUND_FENCE_OPEN } from '../src/playground/playgroundFence';

/**
 * Regression battery for the D-07/D-08 anchor contract (06-01-PLAN.md
 * Task 2), extended in Phase 7 (07-02-PLAN.md Task 1) for the 4th, OPTIONAL
 * `playground` section (D-02/D-03, 07-RESEARCH.md Pitfall 2). Every failure
 * mode `parseAgentSections()` must report, plus the D-08 non-negotiable: it
 * never repairs a broken contract by falling back to heading text, and it
 * never returns a region computed from the wrong occurrence of a duplicated
 * marker.
 */

/** A pre-Phase-7 agent note body: exactly the three required sections, no playground anchors at all. */
function makeLegacyThreeSectionBody(): string {
	const lines: string[] = [];
	for (const id of REQUIRED_AGENT_SECTION_IDS) {
		lines.push(openAnchor(id));
		lines.push(AGENT_SECTION_HEADINGS[id]);
		lines.push('');
		lines.push(closeAnchor(id));
	}
	return lines.join('\n') + '\n';
}

describe('parseAgentSections', () => {
	it('happy path: parses generateAgentBody() into four regions (three original + playground) whose content starts with the matching heading', () => {
		const result = parseAgentSections(generateAgentBody());
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.sections).toHaveLength(4);
		expect(result.sections[0]?.id).toBe('system-prompt');
		expect(result.sections[0]?.content.startsWith(AGENT_SECTION_HEADINGS['system-prompt'])).toBe(true);
		expect(result.sections[1]?.id).toBe('exemplos');
		expect(result.sections[1]?.content.startsWith(AGENT_SECTION_HEADINGS.exemplos)).toBe(true);
		expect(result.sections[2]?.id).toBe('changelog');
		expect(result.sections[2]?.content.startsWith(AGENT_SECTION_HEADINGS.changelog)).toBe(true);
		expect(result.sections[3]?.id).toBe('playground');
		expect(result.sections[3]?.content.startsWith(AGENT_SECTION_HEADINGS.playground)).toBe(true);
	});

	it('D-03 backward compatibility: a pre-Phase-7 body with only the three required sections and no playground markers at all parses ok with exactly three regions', () => {
		const result = parseAgentSections(makeLegacyThreeSectionBody());
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.sections).toHaveLength(3);
		expect(result.sections.map((s) => s.id)).toEqual(['system-prompt', 'exemplos', 'changelog']);
	});

	it('missing anchor: removing the system-prompt close anchor fails with problem "missing" and names that exact marker', () => {
		const lines = generateAgentBody().split('\n');
		const withoutClose = lines.filter((line) => line !== closeAnchor('system-prompt'));
		const result = parseAgentSections(withoutClose.join('\n'));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.problem).toBe('missing');
		expect(result.marker).toBe(closeAnchor('system-prompt'));
	});

	it('duplicate anchor (D-07/D-08 motivating case): a changelog open-anchor line pasted inside the System Prompt region fails with problem "duplicate" and never returns a computed changelog region', () => {
		const lines = generateAgentBody().split('\n');
		// Insert directly before the system-prompt close anchor — inside the
		// System Prompt region — exactly what a user documenting the anchor
		// syntax to an AI, inside their own system prompt, would produce.
		const closeIdx = lines.indexOf(closeAnchor('system-prompt'));
		lines.splice(closeIdx, 0, openAnchor('changelog'));
		const result = parseAgentSections(lines.join('\n'));

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.problem).toBe('duplicate');
		expect(result.marker).toBe(openAnchor('changelog'));
		// Key assertion: failing noisily is the behavior, not a computed
		// changelog region from the wrong (misplaced) occurrence.
		expect('sections' in result).toBe(false);
	});

	it('out-of-order: emitting the changelog section before system-prompt fails with problem "out-of-order"', () => {
		const body = [
			openAnchor('changelog'),
			AGENT_SECTION_HEADINGS.changelog,
			'',
			closeAnchor('changelog'),
			openAnchor('system-prompt'),
			AGENT_SECTION_HEADINGS['system-prompt'],
			'',
			closeAnchor('system-prompt'),
			openAnchor('exemplos'),
			AGENT_SECTION_HEADINGS.exemplos,
			'',
			closeAnchor('exemplos'),
		].join('\n');

		const result = parseAgentSections(body);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.problem).toBe('out-of-order');
	});

	it('non-match by substring: a marker string embedded mid-paragraph (not alone on its line) does not count as an occurrence — the real body still parses ok', () => {
		const lines = generateAgentBody().split('\n');
		const closeIdx = lines.indexOf(closeAnchor('system-prompt'));
		lines.splice(closeIdx, 0, `Note: the marker looks like ${openAnchor('changelog')} but is inline here.`);
		const result = parseAgentSections(lines.join('\n'));

		expect(result.ok).toBe(true);
	});

	it('heading insensitivity: renaming "## System Prompt" inside the anchored region does not affect parsing or the reported boundaries', () => {
		const original = parseAgentSections(generateAgentBody());
		expect(original.ok).toBe(true);
		if (!original.ok) return;

		const renamed = generateAgentBody().replace('## System Prompt', '## Prompt do Sistema');
		const result = parseAgentSections(renamed);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.sections[0]?.openLine).toBe(original.sections[0]?.openLine);
		expect(result.sections[0]?.closeLine).toBe(original.sections[0]?.closeLine);
	});

	it('empty body and whitespace-only body both fail with problem "missing"', () => {
		const empty = parseAgentSections('');
		expect(empty.ok).toBe(false);
		if (!empty.ok) expect(empty.problem).toBe('missing');

		const whitespace = parseAgentSections('   \n\n   \n');
		expect(whitespace.ok).toBe(false);
		if (!whitespace.ok) expect(whitespace.problem).toBe('missing');
	});

	describe('D-03 playground optionality', () => {
		it('only the playground open anchor present (no close) fails with problem "missing" naming the close marker', () => {
			const lines = makeLegacyThreeSectionBody().replace(/\n$/, '').split('\n');
			lines.push(openAnchor('playground'));
			const result = parseAgentSections(lines.join('\n'));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('missing');
			expect(result.marker).toBe(closeAnchor('playground'));
		});

		it('only the playground close anchor present (no open) fails with problem "missing" naming the open marker', () => {
			const lines = makeLegacyThreeSectionBody().replace(/\n$/, '').split('\n');
			lines.push(closeAnchor('playground'));
			const result = parseAgentSections(lines.join('\n'));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('missing');
			expect(result.marker).toBe(openAnchor('playground'));
		});

		it('a duplicated playground marker anywhere in the body fails with problem "duplicate"', () => {
			const lines = generateAgentBody().split('\n');
			lines.push(openAnchor('playground'));
			const result = parseAgentSections(lines.join('\n'));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('duplicate');
			expect(result.marker).toBe(openAnchor('playground'));
		});

		it('the playground section positioned before the changelog section fails with problem "out-of-order"', () => {
			const body = [
				openAnchor('system-prompt'),
				AGENT_SECTION_HEADINGS['system-prompt'],
				'',
				closeAnchor('system-prompt'),
				openAnchor('exemplos'),
				AGENT_SECTION_HEADINGS.exemplos,
				'',
				closeAnchor('exemplos'),
				openAnchor('playground'),
				...generatePlaygroundSectionContent().split('\n'),
				closeAnchor('playground'),
				openAnchor('changelog'),
				AGENT_SECTION_HEADINGS.changelog,
				'',
				closeAnchor('changelog'),
			].join('\n');

			const result = parseAgentSections(body);
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('out-of-order');
		});
	});

	describe('classification invariant', () => {
		it('every id in AGENT_SECTION_IDS belongs to exactly one of REQUIRED_AGENT_SECTION_IDS/OPTIONAL_AGENT_SECTION_IDS, and parseAgentSections(appendReferenceNoticeSection(generateAgentBody())) returns exactly AGENT_SECTION_IDS.length regions', () => {
			for (const id of AGENT_SECTION_IDS) {
				const inRequired = (REQUIRED_AGENT_SECTION_IDS as readonly string[]).includes(id);
				const inOptional = (OPTIONAL_AGENT_SECTION_IDS as readonly string[]).includes(id);
				expect(inRequired !== inOptional).toBe(true);
			}
			// 08-02-PLAN.md Task 1: generateAgentBody() alone no longer contains
			// every id in AGENT_SECTION_IDS (it never emits reference-notice, a
			// direct and intended consequence of D-17 — see the dedicated
			// assertion below). appendReferenceNoticeSection() is what produces a
			// body that genuinely contains all five sections.
			const result = parseAgentSections(appendReferenceNoticeSection(generateAgentBody()));
			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.sections).toHaveLength(AGENT_SECTION_IDS.length);
		});

		it('generateAgentBody() alone (no reference-notice) produces REQUIRED_AGENT_SECTION_IDS.length + 1 regions — the three required plus playground', () => {
			const result = parseAgentSections(generateAgentBody());
			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.sections).toHaveLength(REQUIRED_AGENT_SECTION_IDS.length + 1);
		});
	});

	describe('D-17 reference-notice optionality', () => {
		it('only the reference-notice open anchor present (no close) fails with problem "missing" naming the close marker', () => {
			const lines = generateAgentBody().replace(/\n$/, '').split('\n');
			lines.push(openAnchor('reference-notice'));
			const result = parseAgentSections(lines.join('\n'));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('missing');
			expect(result.marker).toBe(closeAnchor('reference-notice'));
		});

		it('only the reference-notice close anchor present (no open) fails with problem "missing" naming the open marker', () => {
			const lines = generateAgentBody().replace(/\n$/, '').split('\n');
			lines.push(closeAnchor('reference-notice'));
			const result = parseAgentSections(lines.join('\n'));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('missing');
			expect(result.marker).toBe(openAnchor('reference-notice'));
		});

		it('a duplicated reference-notice marker anywhere in the body fails with problem "duplicate"', () => {
			const body = appendReferenceNoticeSection(generateAgentBody());
			const lines = body.split('\n');
			lines.push(openAnchor('reference-notice'));
			const result = parseAgentSections(lines.join('\n'));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('duplicate');
			expect(result.marker).toBe(openAnchor('reference-notice'));
		});

		it('the reference-notice section positioned before the changelog section fails with problem "out-of-order"', () => {
			const body = [
				openAnchor('system-prompt'),
				AGENT_SECTION_HEADINGS['system-prompt'],
				'',
				closeAnchor('system-prompt'),
				openAnchor('exemplos'),
				AGENT_SECTION_HEADINGS.exemplos,
				'',
				closeAnchor('exemplos'),
				openAnchor('reference-notice'),
				...generateReferenceNoticeSectionContent().split('\n'),
				closeAnchor('reference-notice'),
				openAnchor('changelog'),
				AGENT_SECTION_HEADINGS.changelog,
				'',
				closeAnchor('changelog'),
			].join('\n');

			const result = parseAgentSections(body);
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.problem).toBe('out-of-order');
		});

		it('both reference-notice anchors absent is a valid state — the section simply does not appear in sections', () => {
			const result = parseAgentSections(generateAgentBody());
			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.sections.some((s) => s.id === 'reference-notice')).toBe(false);
		});
	});
});

describe('generateAgentBody', () => {
	it('is deterministic across calls', () => {
		expect(generateAgentBody()).toBe(generateAgentBody());
	});

	it('produces a fourth (playground) section whose content contains the heading and an empty pas-playground fence', () => {
		const result = parseAgentSections(generateAgentBody());
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const playground = result.sections.find((s) => s.id === 'playground');
		expect(playground?.content).toContain(AGENT_SECTION_HEADINGS.playground);
		expect(playground?.content).toContain(PLAYGROUND_FENCE_OPEN);
		expect(playground?.content).toContain(PLAYGROUND_FENCE_CLOSE);
	});

	it('08-02-PLAN.md D-17: never emits a reference-notice anchor — body composition by platform is the caller\'s job', () => {
		const body = generateAgentBody();
		expect(body).not.toContain(openAnchor('reference-notice'));
		expect(body).not.toContain(closeAnchor('reference-notice'));
	});
});

describe('generateReferenceNoticeSectionContent', () => {
	it('joins the heading, a blank line, and the reference-only warning paragraph', () => {
		const content = generateReferenceNoticeSectionContent();
		const lines = content.split('\n');
		expect(lines[0]).toBe(AGENT_SECTION_HEADINGS['reference-notice']);
		expect(lines[1]).toBe('');
		expect(content).toContain('apenas referência');
		expect(content).toContain('destinos');
		expect(content).not.toContain('`');
	});
});

describe('bodyHasAnyAgentAnchor', () => {
	it('is false for a body free of any pas: anchor', () => {
		expect(bodyHasAnyAgentAnchor('# Some Note\n\nJust ordinary prose.')).toBe(false);
	});

	it('is true for a body with a single loose anchor (the partial-anchors case Plan 06-06 must refuse)', () => {
		expect(bodyHasAnyAgentAnchor(`# Some Note\n\n${openAnchor('system-prompt')}\n\nText.`)).toBe(true);
	});

	it('is true for a body with a single loose reference-notice anchor', () => {
		expect(bodyHasAnyAgentAnchor(`# Some Note\n\n${openAnchor('reference-notice')}\n\nText.`)).toBe(true);
	});
});

describe('replaceSectionContent', () => {
	it('replaces only the targeted section, preserving the other three regions and all eight anchor lines byte-for-byte', () => {
		const body = generateAgentBody();
		const replaced = replaceSectionContent(body, 'system-prompt', '## System Prompt\n\nVocê é um revisor de PRs.');

		const anchors = [
			openAnchor('system-prompt'),
			closeAnchor('system-prompt'),
			openAnchor('exemplos'),
			closeAnchor('exemplos'),
			openAnchor('changelog'),
			closeAnchor('changelog'),
			openAnchor('playground'),
			closeAnchor('playground'),
		];
		for (const anchor of anchors) {
			const count = replaced.split('\n').filter((line) => line.trim() === anchor).length;
			expect(count).toBe(1);
		}

		const originalParsed = parseAgentSections(body);
		const replacedParsed = parseAgentSections(replaced);
		expect(originalParsed.ok).toBe(true);
		expect(replacedParsed.ok).toBe(true);
		if (!originalParsed.ok || !replacedParsed.ok) return;

		expect(replacedParsed.sections[1]?.content).toBe(originalParsed.sections[1]?.content);
		expect(replacedParsed.sections[2]?.content).toBe(originalParsed.sections[2]?.content);
		expect(replacedParsed.sections[3]?.content).toBe(originalParsed.sections[3]?.content);
		expect(replacedParsed.sections[0]?.content).toBe('## System Prompt\n\nVocê é um revisor de PRs.');
	});

	it('replaces only the playground section content, preserving the other three regions byte-for-byte', () => {
		const body = generateAgentBody();
		const replaced = replaceSectionContent(body, 'playground', '## Playground\n\n```pas-playground\nolá\n```');

		const originalParsed = parseAgentSections(body);
		const replacedParsed = parseAgentSections(replaced);
		expect(originalParsed.ok).toBe(true);
		expect(replacedParsed.ok).toBe(true);
		if (!originalParsed.ok || !replacedParsed.ok) return;

		expect(replacedParsed.sections[0]?.content).toBe(originalParsed.sections[0]?.content);
		expect(replacedParsed.sections[1]?.content).toBe(originalParsed.sections[1]?.content);
		expect(replacedParsed.sections[2]?.content).toBe(originalParsed.sections[2]?.content);
		expect(replacedParsed.sections[3]?.content).toBe('## Playground\n\n```pas-playground\nolá\n```');
	});

	it('throws an Error when called on a body that does not parse', () => {
		expect(() => replaceSectionContent('not an agent note body at all', 'system-prompt', 'x')).toThrow(Error);
	});
});

describe('appendPlaygroundSection', () => {
	it('appends the playground section right after the changelog close anchor, producing a body identical to generateAgentBody() for a freshly-skeleton legacy note', () => {
		const legacy = makeLegacyThreeSectionBody();
		const appended = appendPlaygroundSection(legacy);
		expect(appended).toBe(generateAgentBody());
	});

	it('preserves the three original sections byte-for-byte when appending to a legacy note with real content', () => {
		const legacyLines = [
			openAnchor('system-prompt'),
			AGENT_SECTION_HEADINGS['system-prompt'],
			'',
			'Você é um revisor de código.',
			closeAnchor('system-prompt'),
			openAnchor('exemplos'),
			AGENT_SECTION_HEADINGS.exemplos,
			'',
			closeAnchor('exemplos'),
			openAnchor('changelog'),
			AGENT_SECTION_HEADINGS.changelog,
			'',
			'- 2026-07-27 10:00 — System Prompt',
			closeAnchor('changelog'),
		];
		const legacy = legacyLines.join('\n') + '\n';

		const appended = appendPlaygroundSection(legacy);
		const parsedBefore = parseAgentSections(legacy);
		const parsedAfter = parseAgentSections(appended);
		expect(parsedBefore.ok).toBe(true);
		expect(parsedAfter.ok).toBe(true);
		if (!parsedBefore.ok || !parsedAfter.ok) return;

		expect(parsedAfter.sections).toHaveLength(4);
		expect(parsedAfter.sections[0]?.content).toBe(parsedBefore.sections[0]?.content);
		expect(parsedAfter.sections[1]?.content).toBe(parsedBefore.sections[1]?.content);
		expect(parsedAfter.sections[2]?.content).toBe(parsedBefore.sections[2]?.content);
		expect(parsedAfter.sections[3]?.id).toBe('playground');
	});

	it('throws an Error when the body already has a playground section', () => {
		expect(() => appendPlaygroundSection(generateAgentBody())).toThrow(Error);
	});

	it('throws an Error when the body does not parse', () => {
		expect(() => appendPlaygroundSection('not an agent note body at all')).toThrow(Error);
	});
});

describe('appendReferenceNoticeSection', () => {
	it('appends after the playground close anchor, producing a body that parses with 5 regions in canonical order and whose new region contains the heading and warning text', () => {
		const body = generateAgentBody();
		const appended = appendReferenceNoticeSection(body);
		const result = parseAgentSections(appended);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.sections).toHaveLength(5);
		expect(result.sections.map((s) => s.id)).toEqual([
			'system-prompt',
			'exemplos',
			'changelog',
			'playground',
			'reference-notice',
		]);
		const referenceNotice = result.sections.find((s) => s.id === 'reference-notice');
		expect(referenceNotice?.content).toContain(AGENT_SECTION_HEADINGS['reference-notice']);
		expect(referenceNotice?.content).toContain('apenas referência');
	});

	it('is additive: every line of the input body appears, in the same order, in the output body', () => {
		const body = generateAgentBody();
		const appended = appendReferenceNoticeSection(body);
		const inputLines = body.split('\n');
		const outputLines = appended.split('\n');
		let cursor = 0;
		for (const line of inputLines) {
			const foundAt = outputLines.indexOf(line, cursor);
			expect(foundAt).toBeGreaterThanOrEqual(cursor);
			cursor = foundAt + 1;
		}
	});

	it('on a legacy body with no playground section, inserts reference-notice right after the changelog close anchor', () => {
		const legacy = makeLegacyThreeSectionBody();
		const appended = appendReferenceNoticeSection(legacy);
		const result = parseAgentSections(appended);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.sections).toHaveLength(4);
		expect(result.sections.map((s) => s.id)).toEqual(['system-prompt', 'exemplos', 'changelog', 'reference-notice']);
	});

	it('composing appendPlaygroundSection after appendReferenceNoticeSection over a legacy 3-section body still produces a body that parses with 5 regions in canonical order', () => {
		const legacy = makeLegacyThreeSectionBody();
		const withNotice = appendReferenceNoticeSection(legacy);
		const withBoth = appendPlaygroundSection(withNotice);
		const result = parseAgentSections(withBoth);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.sections).toHaveLength(5);
		expect(result.sections.map((s) => s.id)).toEqual([
			'system-prompt',
			'exemplos',
			'changelog',
			'playground',
			'reference-notice',
		]);
	});

	it('throws an Error when the body already has a reference-notice section', () => {
		const appended = appendReferenceNoticeSection(generateAgentBody());
		expect(() => appendReferenceNoticeSection(appended)).toThrow(Error);
	});

	it('throws an Error when the body does not parse', () => {
		expect(() => appendReferenceNoticeSection('not an agent note body at all')).toThrow(Error);
	});
});
