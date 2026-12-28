/**
 * Shared prompt-note text extraction: the frontmatter/body split and the
 * boundary between the prompt and its saved responses. The run orchestrator,
 * the copy command and the search index all use this module, so they can
 * never disagree about what counts as "the prompt".
 *
 * The boundary, in order of authority:
 *  1. `<!-- pas:response -->`, written since 1.2. A "Response" heading above
 *     it is the user's own text.
 *  2. For notes written by 1.0, the first "Response" heading (any level),
 *     provided a recorded run follows it somewhere below. Anchoring on the
 *     FIRST heading matters: a real note had `# Response` and later
 *     `## Response`, and anchoring on the second sent old answers to the
 *     provider (G-04-2).
 *  3. Otherwise there is no response section: a "Response" heading with no
 *     recorded run is an instruction, not an answer.
 */

export const RESPONSE_MARKER = '<!-- pas:response -->';

const MARKER_PATTERN = /^<!-- pas:response -->[ \t]*$/m;
const RESPONSE_HEADING_PATTERN = /^#{1,6} Response[ \t]*$/m;
/** What a run leaves behind: `### Provider / model — YYYY-MM-DD HH:mm`. */
const RECORDED_RUN_PATTERN = /^### .+ \/ .+ — \d{4}-\d{2}-\d{2} \d{2}:\d{2}[ \t]*$/m;
/** `\r?` throughout: a note saved with Windows line endings is still a note. */
const FRONTMATTER_PATTERN = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** Splits raw note text into its frontmatter block (delimiters included, verbatim) and body. */
export function splitRaw(raw: string): { fmBlock: string; body: string } {
	const fmBlock = raw.match(FRONTMATTER_PATTERN)?.[0] ?? '';
	return { fmBlock, body: raw.slice(fmBlock.length) };
}

export interface ResponseBoundary {
	/** Offset where the response section starts; everything before it is the prompt. */
	start: number;
	/** Offset where the saved answers start, past the marker and heading lines. */
	contentStart: number;
	/** False for a section written by 1.0, which has no marker yet. */
	marked: boolean;
}

/** Locates the response section in `body` (frontmatter already stripped). */
export function findResponseBoundary(body: string): ResponseBoundary | null {
	const marker = body.match(MARKER_PATTERN);
	if (marker?.index !== undefined) {
		const afterMarker = marker.index + marker[0].length;
		const heading = body.slice(afterMarker).match(/^\s*#{1,6} Response[ \t]*(?=\r?\n|$)/);
		return { start: marker.index, contentStart: afterMarker + (heading?.[0].length ?? 0), marked: true };
	}
	const heading = body.match(RESPONSE_HEADING_PATTERN);
	if (heading?.index === undefined) return null;
	const contentStart = heading.index + heading[0].length;
	if (!RECORDED_RUN_PATTERN.test(body.slice(contentStart))) return null;
	return { start: heading.index, contentStart, marked: false };
}

/** The note text above the response section (frontmatter stripped) — what gets sent as the prompt. */
export function extractPromptBody(raw: string): string {
	const { body } = splitRaw(raw);
	const boundary = findResponseBoundary(body);
	return (boundary ? body.slice(0, boundary.start) : body).trim();
}

/** The saved answers, for the search index. */
export function extractResponseText(raw: string): string {
	const { body } = splitRaw(raw);
	const boundary = findResponseBoundary(body);
	return boundary ? body.slice(boundary.contentStart).trim() : '';
}

/** True when the note has a "Response" heading that is being read as prompt text only because no run is recorded yet. */
export function isResponseHeadingAmbiguous(raw: string): boolean {
	const { body } = splitRaw(raw);
	return findResponseBoundary(body) === null && RESPONSE_HEADING_PATTERN.test(body);
}
