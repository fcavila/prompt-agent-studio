/**
 * The block an instructions note owns inside a shared file such as AGENTS.md
 * or CLAUDE.md. Everything outside the two markers belongs to the user and is
 * kept byte for byte. A malformed block is reported, never repaired by guess.
 */

export type BlockProblem = 'duplicate' | 'out-of-order' | 'unclosed';

export type BlockLookup =
	| { ok: true; content: string; start: number; end: number }
	| { ok: true; content: null }
	| { ok: false; problem: BlockProblem };

export function blockMarkers(name: string): { open: string; close: string } {
	return { open: `<!-- pas:instructions ${name} -->`, close: `<!-- /pas:instructions ${name} -->` };
}

/** `start` and `end` are offsets that include both markers. `content` uses `\n`. */
export function findBlock(text: string, name: string): BlockLookup {
	const { open, close } = blockMarkers(name);
	const opens = linePositions(text, open);
	const closes = linePositions(text, close);
	if (opens.length === 0 && closes.length === 0) return { ok: true, content: null };
	if (opens.length > 1 || closes.length > 1) return { ok: false, problem: 'duplicate' };
	const [start] = opens;
	const [closeStart] = closes;
	if (start === undefined || closeStart === undefined) return { ok: false, problem: 'unclosed' };
	if (closeStart < start) return { ok: false, problem: 'out-of-order' };
	const content = text.slice(start + open.length, closeStart).replace(/\r\n/g, '\n').trim();
	return { ok: true, content, start, end: closeStart + close.length };
}

function linePositions(text: string, marker: string): number[] {
	const positions: number[] = [];
	for (let at = text.indexOf(marker); at !== -1; at = text.indexOf(marker, at + 1)) {
		const before = at === 0 || text[at - 1] === '\n';
		const after = text.slice(at + marker.length).match(/^[ \t]*(?:\r?\n|$)/) !== null;
		if (before && after) positions.push(at);
	}
	return positions;
}

/** Names of every block opened in `text`. */
export function blockNames(text: string): string[] {
	return [...text.matchAll(/^<!-- pas:instructions ([a-z0-9-]+) -->/gm)].map((match) => match[1] ?? '');
}

/** `text` with the block (or the one it had under `previousName`) replaced, or added at the end. Follows the file's own line endings. Throws on a malformed block. */
export function writeBlock(text: string, name: string, content: string, previousName = name): string {
	const found = findBlock(text, previousName);
	if (!found.ok) throw new Error(found.problem);
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const { open, close } = blockMarkers(name);
	const block = [open, ...content.trim().split('\n'), close].join(eol);
	if (found.content !== null) return text.slice(0, found.start) + block + text.slice(found.end);
	const base = text.trimEnd();
	return `${base ? base + eol + eol : ''}${block}${eol}`;
}

/** `text` without the block and the blank line that followed it. The rest is kept as it is. Throws on a malformed block. */
export function removeBlock(text: string, name: string): string {
	const found = findBlock(text, name);
	if (!found.ok) throw new Error(found.problem);
	if (found.content === null) return text;
	const before = text.slice(0, found.start);
	const after = text.slice(found.end);
	if (after.trim()) return before + after.replace(/^(?:[ \t]*\r?\n){1,2}/, '');
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	return before.trim() ? before.trimEnd() + eol : '';
}
