/**
 * Shared anchor contract for agent notes (D-07/D-08) — the skeleton
 * generator and the tolerant-to-zero section parser that Phase 6's whole
 * agent-note pipeline is built on, and that Phases 7-8 will import as-is.
 *
 * WHY a comment-anchor contract instead of parsing by heading text, mirroring
 * `src/search/noteParsing.ts`'s own doc comment on the same class of defect
 * (WR-05/G-04-2): a heading-text boundary breaks the instant a user's own
 * content contains a line that looks like a heading — and for an agent note,
 * that's not a hypothetical. The System Prompt section IS free-form text the
 * user authors, and it is entirely plausible for a user writing/instructing
 * an AI about how this very anchor contract works to paste a line like
 * `## Changelog` (or the anchor comment itself) as an example, inside their
 * own System Prompt. An HTML-comment-per-line marker, checked by EXACT full
 * line equality (never `indexOf`/substring/regex-in-paragraph matching), is
 * both invisible in Obsidian's Reading View and far less likely to appear
 * by accident in ordinary prose than a bare heading line — and when it does
 * still collide (the pathological case above), `parseAgentSections()` fails
 * loudly by naming the duplicated marker rather than silently picking the
 * wrong occurrence (D-08 — never repair by inference).
 *
 * Deliberately has NO `obsidian` import — pure, independently unit-testable
 * without a real Obsidian renderer, same discipline as
 * `src/storage/slugify.ts` and `src/search/noteParsing.ts`.
 *
 * Phase 7 (D-02/D-03, 07-RESEARCH.md Pitfall 2): a 4th section, `playground`,
 * was added — but NOT as a naive append to a single flat array. Every
 * pre-Phase-7 agent note has exactly three sections and no playground
 * anchors, and `parseAgentSections()` must keep accepting that shape. The
 * required/optional classification below is the primary representation;
 * `AGENT_SECTION_IDS` is a derived spread so every existing consumer
 * (`generateAgentBody`, `changelogDiff.ts`, `adoptAgentNote.ts`) keeps
 * seeing a flat array in the same order as before, with `playground`
 * appended at the end.
 *
 * Phase 8 (D-17, 08-CONTEXT.md/08-02-PLAN.md): a 5th section,
 * `reference-notice`, was added by the exact same optional mechanism.
 * `generateAgentBody()` does NOT emit it — composing the body by platform is
 * the caller's job (`createAgentNote.ts` for new notes, `adoptAgentNote.ts`
 * for legacy ones). Like `playground`, it falls into `outside` in the
 * changelog comparison (`changelogDiff.ts`) — no change needed there.
 */

import { emptyPlaygroundFence } from '../playground/playgroundFence';
import { noteLanguage } from '../storage/paths';
import { propertyName } from '../storage/properties';

export const REQUIRED_AGENT_SECTION_IDS = ['system-prompt', 'exemplos', 'changelog'] as const;

export const OPTIONAL_AGENT_SECTION_IDS = ['playground', 'reference-notice'] as const;

export const AGENT_SECTION_IDS = [...REQUIRED_AGENT_SECTION_IDS, ...OPTIONAL_AGENT_SECTION_IDS] as const;

export type AgentSectionId = (typeof AGENT_SECTION_IDS)[number];

/** Headings are only text for people: the anchors, not these, delimit a section. */
export function sectionHeading(id: AgentSectionId): string {
	const portuguese = noteLanguage() === 'pt';
	switch (id) {
		case 'system-prompt':
			return '## System Prompt';
		case 'exemplos':
			return portuguese ? '## Exemplos' : '## Examples';
		case 'changelog':
			return '## Changelog';
		case 'playground':
			return '## Playground';
		case 'reference-notice':
			return portuguese ? '## Referência' : '## Reference';
	}
}

/**
 * The System Prompt section without its heading. A blank line typed above the
 * heading must not send it along, and a heading the user deleted must not cost
 * the first line of the text.
 */
export function systemPromptText(sections: readonly AgentSectionRegion[]): string {
	const content = sections.find(({ id }) => id === 'system-prompt')?.content ?? '';
	const [first = '', ...rest] = content.trim().split('\n');
	const isHeading = /^#{1,6} +system prompt\s*$/i.test(first) || (/^#{1,6} /.test(first) && content.startsWith(first));
	return isHeading ? rest.join('\n').trim() : content.trim();
}

/** The examples anchor has an English spelling too; every note is read in either one. */
const anchorName = (id: AgentSectionId) => (id === 'exemplos' && noteLanguage() === 'en' ? 'examples' : id);

export function openAnchor(id: AgentSectionId): string {
	return `<!-- pas:${anchorName(id)} -->`;
}

export function closeAnchor(id: AgentSectionId): string {
	return `<!-- /pas:${anchorName(id)} -->`;
}

/** The anchor on this line, in the spelling `openAnchor`/`closeAnchor` use now. */
function readAnchor(line: string): string {
	const trimmed = line.trim();
	const spelling = /^<!-- (\/?)pas:(?:exemplos|examples) -->$/.exec(trimmed);
	return spelling ? `<!-- ${spelling[1]}pas:${anchorName('exemplos')} -->` : trimmed;
}

/**
 * The 4th section's content (D-02): heading, one blank line, and an empty
 * `pas-playground` fence — built from `playgroundFence.ts`'s shared
 * constants rather than duplicating the fence identifier literal here.
 */
export function generatePlaygroundSectionContent(): string {
	return [sectionHeading('playground'), '', emptyPlaygroundFence()].join('\n');
}

/**
 * The 5th section's content (D-17, Phase 8): heading, one blank line, and a
 * plain-prose paragraph stating the note is reference-only and that no file
 * is written outside the vault for this platform. Mirrors
 * `generatePlaygroundSectionContent()` line-for-line. No backtick in the
 * paragraph text — it's read both in Reading View and by tools that don't
 * render Markdown.
 */
export function generateReferenceNoticeSectionContent(): string {
	return [
		sectionHeading('reference-notice'),
		'',
		noteLanguage() === 'pt'
			? `Esta nota é apenas referência: agentes desta plataforma ficam na internet, não em arquivos. O Prompt and Agent Studio só escreve fora do cofre se a Property ${propertyName('destinations')} listar outra ferramenta.`
			: `This note is for reference only: agents on this platform live online, not in files. Prompt and Agent Studio writes outside the vault only if the ${propertyName('destinations')} Property lists another tool.`,
	].join('\n');
}

/**
 * The section ids `generateAgentBody()` emits — every required section plus
 * `playground`, but deliberately NOT `reference-notice` (D-17, Phase 8):
 * that 5th section is conditioned on the note's `platform` and is the
 * caller's job to append (`createAgentNote.ts`), never something
 * `generateAgentBody()` decides on its own since it takes no parameter.
 */
const GENERATED_BODY_SECTION_IDS: readonly AgentSectionId[] = AGENT_SECTION_IDS.filter(
	(id) => id !== 'reference-notice'
);

/**
 * Deterministic skeleton for a brand-new agent note body (D-06/D-07): for
 * each section id, in order, the opening anchor line, the section content,
 * and the closing anchor line. The three original sections carry no
 * placeholder text — a new agent note's System Prompt starts genuinely
 * empty (D-01/D-06/D-07, the same "note is born empty" precedent Phase 3
 * fixed for prompts). The 4th (playground) section is the one exception:
 * it's born with the heading and an empty test-input fence already inside
 * (D-02) — there is no manual step to make the playground exist. The 5th
 * (reference-notice) section is NEVER emitted here — see
 * `GENERATED_BODY_SECTION_IDS`.
 */
export function generateAgentBody(): string {
	const lines: string[] = [];
	for (const id of GENERATED_BODY_SECTION_IDS) {
		lines.push(openAnchor(id));
		if (id === 'playground') {
			lines.push(...generatePlaygroundSectionContent().split('\n'));
		} else {
			lines.push(sectionHeading(id));
			lines.push('');
		}
		lines.push(closeAnchor(id));
	}
	return lines.join('\n') + '\n';
}

/** Matches a whole trimmed line that is exactly one of the `pas:` anchor comments (open or close, any section id). */
const ANY_ANCHOR_LINE_PATTERN = /^<!-- \/?pas:[a-z-]+ -->$/;

/**
 * True if `body` contains at least one line (after `trim()`) that is exactly
 * an anchor comment — the guard the adoption command (Plan 06-06) uses to
 * refuse a note with partial/foreign anchors rather than silently wrapping
 * it a second time.
 */
export function bodyHasAnyAgentAnchor(body: string): boolean {
	return body.split('\n').some((line) => ANY_ANCHOR_LINE_PATTERN.test(line.trim()));
}

export type ParseAgentSectionsProblem = 'missing' | 'duplicate' | 'out-of-order';

export interface AgentSectionRegion {
	id: AgentSectionId;
	/** Line index (0-based, within `body.split('\n')`) of the opening anchor. */
	openLine: number;
	/** Line index (0-based) of the closing anchor. */
	closeLine: number;
	/** The lines strictly between the anchors (heading included), joined by `\n`. */
	content: string;
}

export type ParseAgentSectionsResult =
	| { ok: true; sections: AgentSectionRegion[] }
	| { ok: false; marker: string; problem: ParseAgentSectionsProblem };

/**
 * Scans `body` line-by-line for the `pas:` anchors, matching each candidate
 * line by EXACT equality after `trim()` — never a substring or regex match
 * against a whole line/paragraph (D-08, the WR-05/G-04-2 defect class this
 * whole module exists to avoid).
 *
 * Required sections (`REQUIRED_AGENT_SECTION_IDS`) behave exactly as before
 * Phase 7: zero occurrences of either anchor is `missing`, more than one is
 * `duplicate` — the zero-tolerance is unchanged. Optional sections
 * (`OPTIONAL_AGENT_SECTION_IDS`) add exactly one new valid state — BOTH
 * anchors absent — which is not an error; the section simply doesn't appear
 * in the returned `sections`. Any other combination for an optional section
 * (only one of the two anchors present, or either anchor duplicated) is
 * still a hard failure naming the offending marker — the D-03 opt-in never
 * relaxes the D-08 zero-tolerance, it only conditions it on presence.
 *
 * Whichever sections ARE present (all required ones, plus any optional ones
 * whose pair is complete) must appear in `AGENT_SECTION_IDS` order — this is
 * checked only across the markers actually found, never assuming a fixed
 * six- or eight-marker layout. `parseAgentSections()` never falls back to
 * inferring a boundary from heading text; a broken contract is reported, not
 * repaired.
 */
export function parseAgentSections(body: string): ParseAgentSectionsResult {
	const lines = body.split('\n');

	const requiredMarkers: string[] = [];
	for (const id of REQUIRED_AGENT_SECTION_IDS) {
		requiredMarkers.push(openAnchor(id), closeAnchor(id));
	}
	const optionalMarkers: string[] = [];
	for (const id of OPTIONAL_AGENT_SECTION_IDS) {
		optionalMarkers.push(openAnchor(id), closeAnchor(id));
	}

	const occurrences = new Map<string, number[]>();
	for (const marker of [...requiredMarkers, ...optionalMarkers]) {
		occurrences.set(marker, []);
	}
	lines.forEach((line, idx) => {
		const idxs = occurrences.get(readAnchor(line));
		if (idxs) {
			idxs.push(idx);
		}
	});

	for (const marker of requiredMarkers) {
		const idxs = occurrences.get(marker) as number[];
		if (idxs.length === 0) {
			return { ok: false, marker, problem: 'missing' };
		}
		if (idxs.length > 1) {
			return { ok: false, marker, problem: 'duplicate' };
		}
	}

	const presentOptionalIds: AgentSectionId[] = [];
	for (const id of OPTIONAL_AGENT_SECTION_IDS) {
		const openMarker = openAnchor(id);
		const closeMarker = closeAnchor(id);
		const openIdxs = occurrences.get(openMarker) as number[];
		const closeIdxs = occurrences.get(closeMarker) as number[];

		if (openIdxs.length === 0 && closeIdxs.length === 0) {
			// Both anchors absent — valid for an optional section (D-03).
			continue;
		}
		if (openIdxs.length === 0) {
			return { ok: false, marker: openMarker, problem: 'missing' };
		}
		if (closeIdxs.length === 0) {
			return { ok: false, marker: closeMarker, problem: 'missing' };
		}
		if (openIdxs.length > 1) {
			return { ok: false, marker: openMarker, problem: 'duplicate' };
		}
		if (closeIdxs.length > 1) {
			return { ok: false, marker: closeMarker, problem: 'duplicate' };
		}
		presentOptionalIds.push(id);
	}

	const presentIds: AgentSectionId[] = [...REQUIRED_AGENT_SECTION_IDS, ...presentOptionalIds];
	const presentMarkers: string[] = [];
	for (const id of presentIds) {
		presentMarkers.push(openAnchor(id), closeAnchor(id));
	}
	const positions = presentMarkers.map((marker) => (occurrences.get(marker) as number[])[0] as number);

	for (let i = 1; i < positions.length; i++) {
		if ((positions[i] as number) <= (positions[i - 1] as number)) {
			return { ok: false, marker: presentMarkers[i] as string, problem: 'out-of-order' };
		}
	}

	const sections: AgentSectionRegion[] = [];
	for (let i = 0; i < presentIds.length; i++) {
		const id = presentIds[i] as AgentSectionId;
		const openLine = positions[i * 2] as number;
		const closeLine = positions[i * 2 + 1] as number;
		sections.push({
			id,
			openLine,
			closeLine,
			content: lines.slice(openLine + 1, closeLine).join('\n'),
		});
	}

	return { ok: true, sections };
}

/**
 * Rebuilds `body` with section `id`'s content (the lines strictly between
 * its anchors) replaced by `newContent`, preserving every other section and
 * all anchor lines byte-for-byte. Throws if `body` doesn't parse, or if
 * section `id` isn't present (e.g. an optional section that was never
 * added) — the caller is expected to have checked `parseAgentSections()`
 * first; this function never repairs a broken contract or invents a missing
 * section.
 */
export function replaceSectionContent(body: string, id: AgentSectionId, newContent: string): string {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		throw new Error(
			`Cannot replace section "${id}": anchor contract is broken (marker ${parsed.marker}, ${parsed.problem}).`
		);
	}
	const region = parsed.sections.find((section) => section.id === id);
	if (!region) {
		throw new Error(`Cannot replace section "${id}": region not found after a successful parse.`);
	}

	const lines = body.split('\n');
	const before = lines.slice(0, region.openLine + 1);
	const after = lines.slice(region.closeLine);
	const newLines = newContent === '' ? [] : newContent.split('\n');
	return [...before, ...newLines, ...after].join('\n');
}

/**
 * D-03: appends the optional playground section to a body that already
 * parses with the three required sections and does NOT yet have a
 * playground section — the operation `Adopt Agent Note Structure` (Plan
 * 07-02, Task 2) performs on a pre-Phase-7 agent note. The new section is
 * inserted immediately after the changelog section's closing anchor line,
 * preserving every other line of `body` byte-for-byte. Throws (never
 * repairs by inference, same discipline as `replaceSectionContent`) if
 * `body` doesn't parse, or if it already has a playground section.
 */
export function appendPlaygroundSection(body: string): string {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		throw new Error(
			`Cannot append playground section: anchor contract is broken (marker ${parsed.marker}, ${parsed.problem}).`
		);
	}
	if (parsed.sections.some((section) => section.id === 'playground')) {
		throw new Error('Cannot append playground section: it already exists.');
	}
	const changelog = parsed.sections.find((section) => section.id === 'changelog');
	if (!changelog) {
		throw new Error('Cannot append playground section: changelog region not found after a successful parse.');
	}

	const lines = body.split('\n');
	const before = lines.slice(0, changelog.closeLine + 1);
	const after = lines.slice(changelog.closeLine + 1);
	const playgroundLines = [
		openAnchor('playground'),
		...generatePlaygroundSectionContent().split('\n'),
		closeAnchor('playground'),
	];
	return [...before, ...playgroundLines, ...after].join('\n');
}

/**
 * D-17 (Phase 8): appends the optional reference-notice section to a body
 * that already parses and does NOT yet have a reference-notice section —
 * used both when composing a new non-claude-code agent note
 * (`createAgentNote()`) and when running `Adopt Agent Note Structure` on a
 * legacy note whose platform isn't claude-code. The insertion anchor is
 * derived from `parseAgentSections()`, never a fixed line: right after the
 * playground section's closing anchor when present, otherwise right after
 * the changelog section's closing anchor — so composing
 * `appendPlaygroundSection`/`appendReferenceNoticeSection` in either order
 * over the same legacy body still lands in `AGENT_SECTION_IDS` canonical
 * order (appending playground always inserts right after changelog,
 * pushing a previously-appended reference-notice section further down).
 * Throws (never repairs by inference, same discipline as
 * `appendPlaygroundSection`) if `body` doesn't parse, or if it already has a
 * reference-notice section.
 */
export function appendReferenceNoticeSection(body: string): string {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		throw new Error(
			`Cannot append reference notice section: anchor contract is broken (marker ${parsed.marker}, ${parsed.problem}).`
		);
	}
	if (parsed.sections.some((section) => section.id === 'reference-notice')) {
		throw new Error('Cannot append reference notice section: it already exists.');
	}
	const anchorSection =
		parsed.sections.find((section) => section.id === 'playground') ??
		parsed.sections.find((section) => section.id === 'changelog');
	if (!anchorSection) {
		throw new Error(
			'Cannot append reference notice section: changelog region not found after a successful parse.'
		);
	}

	const lines = body.split('\n');
	const before = lines.slice(0, anchorSection.closeLine + 1);
	const after = lines.slice(anchorSection.closeLine + 1);
	const referenceNoticeLines = [
		openAnchor('reference-notice'),
		...generateReferenceNoticeSectionContent().split('\n'),
		closeAnchor('reference-notice'),
	];
	return [...before, ...referenceNoticeLines, ...after].join('\n');
}
