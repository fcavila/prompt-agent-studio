/**
 * D-15/D-17/D-18 — formats a changelog entry line and inserts it at the top
 * of the changelog anchored region, as an unbounded, append-only history.
 *
 * Deliberately has NO `obsidian` import and no `window` reference — the
 * timestamp is passed in as an argument (Plan 06-05's orchestrator formats
 * it, reusing `runPrompt.ts`'s own `YYYY-MM-DD HH:mm` shape), keeping this
 * module pure and unit-testable without a real Obsidian renderer, same
 * discipline as `changelogDiff.ts`.
 *
 * Deliberate contrast with `runPrompt.ts`'s `appendSubsection()`: there, the
 * oldest subsection stays on top because reading responses in chronological
 * order matters. Here, the newest entry is always the one worth seeing
 * first, so `insertChangelogEntry` inserts above everything else instead of
 * appending below.
 */

import { parseAgentSections, replaceSectionContent } from './agentAnchors';

/** A full trimmed line that is a Markdown heading (level 1-6) followed by non-whitespace text. */
const HEADING_LINE_PATTERN = /^#{1,6}\s+\S.*$/;

/**
 * `- ${timestamp} — ${changes.join(', ')}`. No text diff, no before/after
 * snippet, no field value ever enters this string — the entry carries only
 * a timestamp and section/Property names (D-15, the privacy prohibition
 * this whole module is built around).
 *
 * Precondition: `changes` MUST be non-empty. Behavior with an empty array is
 * unspecified — the sole caller (`changelogListener.ts`) already guards with
 * `if (changes.length === 0) return;` before ever reaching this function, so
 * that path is unreachable in practice (IN-01); no runtime guard or throw is
 * added here for it, since handling an unreachable case would itself be
 * dead code.
 *
 * WR-03: every label is normalized here — any run of `\r`/`\n` characters is
 * collapsed to a single space — before the line is assembled, so the
 * returned string is always exactly one line. This is the single chokepoint
 * where every label (section-name constants from `changelogDiff.ts` today,
 * and any future source) is joined into the entry line, so normalizing here
 * covers all of them at once; `changelogDiff.ts` itself is deliberately left
 * untouched. Collapsing (not escaping) is sufficient because
 * `agentAnchors.ts`'s parser only recognizes an anchor when a line's full
 * trimmed content equals the anchor comment exactly — a label carrying
 * `<!-- pas:changelog -->` inline, with no newline, is always prefixed by
 * other text and can never match. It's only a newline landing that marker
 * text on a line of its own that can corrupt the anchor contract, so
 * removing every newline removes the entire threat class.
 */
export function formatChangelogEntry(timestamp: string, changes: string[]): string {
	const normalized = changes.map((label) => label.replace(/[\r\n]+/g, ' '));
	return `- ${timestamp} — ${normalized.join(', ')}`;
}

/**
 * Inserts `entryLine` at the top of the changelog list, inside the anchored
 * region. Never removes, rewrites, or reorders an existing entry, and
 * applies no quantity limit (D-18) — the complete history is the
 * deliverable, since the vault has no git.
 *
 * Throws if `body`'s anchors don't parse. The caller is expected to have
 * already checked (D-08); this throw is a safety net, not the normal path.
 */
export function insertChangelogEntry(body: string, entryLine: string): string {
	const parsed = parseAgentSections(body);
	if (!parsed.ok) {
		throw new Error(
			`Cannot insert changelog entry: anchor contract is broken (marker ${parsed.marker}, ${parsed.problem}).`
		);
	}
	const region = parsed.sections.find((section) => section.id === 'changelog');
	if (!region) {
		throw new Error('Cannot insert changelog entry: changelog region not found after a successful parse.');
	}

	return replaceSectionContent(body, 'changelog', insertEntryAtTop(region.content, entryLine));
}

/**
 * The region-content half of `insertChangelogEntry()`, extracted so the
 * external changelog note (`externalChangelog.ts`, `pas:carimbos` block)
 * inserts with exactly the same shape rules: newest entry on top — below the
 * region's first heading line when there is one — leading blank lines of the
 * old list dropped, and the tail normalized to exactly one blank line so the
 * region's shape is stable across the Nth insertion.
 */
export function insertEntryAtTop(regionContent: string, entryLine: string): string {
	const lines = regionContent === '' ? [] : regionContent.split('\n');
	const headingIndex = lines.findIndex((line) => HEADING_LINE_PATTERN.test(line.trim()));

	let newLines: string[];
	if (headingIndex === -1) {
		const rest = lines.slice();
		while (rest.length > 0 && rest[0]?.trim() === '') rest.shift();
		newLines = [entryLine, ...rest];
	} else {
		const before = lines.slice(0, headingIndex + 1);
		const rest = lines.slice(headingIndex + 1);
		while (rest.length > 0 && rest[0]?.trim() === '') rest.shift();
		newLines = [...before, '', entryLine, ...rest];
	}

	// Normalize the tail: drop all trailing blank lines, then append exactly
	// one — this is what keeps the region's shape stable across the Nth
	// insertion, matching what generateAgentBody() itself produces.
	while (newLines.length > 0 && newLines[newLines.length - 1]?.trim() === '') {
		newLines.pop();
	}
	newLines.push('');

	return newLines.join('\n');
}
