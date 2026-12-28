/**
 * Shared code-fence constants for the playground (Phase 7, D-01/D-04) — the
 * literal identifier/open/close lines that both `main.ts` (block
 * registration) and `agentAnchors.ts` (the 4th anchored section) consume, so
 * neither module hand-rolls its own copy of the ` ```pas-playground ` string.
 *
 * Deliberately has NO `obsidian` import — pure, independently unit-testable
 * without a real Obsidian renderer, same discipline as
 * `src/agents/agentAnchors.ts` and `src/storage/slugify.ts`.
 *
 * Plan 07-06 (D-08): `findPlaygroundFence()`/`replaceFenceContent()` below
 * locate and rewrite the fence's inner content by EXACT full-line equality —
 * never a substring/regex-in-paragraph match — for the exact reason
 * `agentAnchors.ts`'s own doc comment explains for the `pas:` anchors:
 * a System Prompt is free-form user text, and it's entirely plausible for a
 * user documenting this very fence syntax to an AI to paste a line like
 * `` ```pas-playground `` as an example inside their own System Prompt. A
 * substring match would silently pick the wrong occurrence; exact-line
 * equality after `trim()` either finds the one real fence or fails loudly
 * naming the problem — the same D-08-from-Phase-6 zero-tolerance this
 * module's sibling anchor contract already established, applied one level
 * deeper (inside a single already-isolated section's content, not the whole
 * note body).
 *
 * Plan 07-07 (T-07-24, closing 07-VERIFICATION.md CR-01): the zero-tolerance
 * above used to apply ONLY to the OPEN line — the CLOSE line was picked by
 * first-occurrence, so a user's test input containing an isolated
 * `` ``` `` line (e.g. pasting a code snippet to test a code-reviewer agent)
 * made the parser silently choose that line as a false close, and the D-08
 * write-back then corrupted the section between the real open and that
 * false close. `findPlaygroundFence()` now collects every CLOSE candidate
 * the same way it already collected every OPEN candidate, and refuses
 * naming `duplicate-close` when more than one exists — never guessing which
 * one is real. The input itself is also validated BEFORE it ever reaches
 * this parser, by the new `inputCollidesWithFence()` guard below, so the
 * plugin's own write path never manufactures this ambiguity in the first
 * place (see `playgroundRun.ts`'s guard order).
 */

export const PLAYGROUND_FENCE_LANGUAGE = 'pas-playground';

export const PLAYGROUND_FENCE_OPEN = '```pas-playground';

export const PLAYGROUND_FENCE_CLOSE = '```';

/** The empty-block skeleton a brand-new agent note's playground section gets (D-02): open fence, one blank line, close fence. */
export function emptyPlaygroundFence(): string {
	return [PLAYGROUND_FENCE_OPEN, '', PLAYGROUND_FENCE_CLOSE].join('\n');
}

export type FindFenceResult =
	| { ok: true; openLine: number; closeLine: number }
	// 'duplicate' (unchanged) means duplicate OPEN line. 'duplicate-close' (new,
	// 07-07) is deliberately a DIFFERENT name for duplicate CLOSE candidates —
	// never reuse 'duplicate' for both ends, or a caller/test pinned to the
	// existing meaning silently breaks.
	| { ok: false; problem: 'missing' | 'duplicate' | 'unclosed' | 'duplicate-close' };

/**
 * Locates the single `pas-playground` fence inside `sectionContent` — the
 * content of an agent note's playground SECTION, already isolated by
 * `parseAgentSections()`, never the whole note body. Scans every line,
 * comparing each `line.trim()` value against `PLAYGROUND_FENCE_OPEN` by
 * exact equality; zero matches is `missing`, more than one is `duplicate`
 * (never guessing which occurrence is the real one). With exactly one open
 * line found, collects EVERY subsequent line exactly equal to
 * `PLAYGROUND_FENCE_CLOSE` the same way (07-07, T-07-24): zero is
 * `unclosed`, more than one is `duplicate-close` (never guessing which
 * occurrence is the real close either), and exactly one is success.
 */
export function findPlaygroundFence(sectionContent: string): FindFenceResult {
	const lines = sectionContent.split('\n');

	const openLines: number[] = [];
	lines.forEach((line, idx) => {
		if (line.trim() === PLAYGROUND_FENCE_OPEN) {
			openLines.push(idx);
		}
	});

	if (openLines.length === 0) {
		return { ok: false, problem: 'missing' };
	}
	if (openLines.length > 1) {
		return { ok: false, problem: 'duplicate' };
	}

	const openLine = openLines[0] as number;

	const closeLines: number[] = [];
	lines.forEach((line, idx) => {
		if (idx > openLine && line.trim() === PLAYGROUND_FENCE_CLOSE) {
			closeLines.push(idx);
		}
	});

	if (closeLines.length === 0) {
		return { ok: false, problem: 'unclosed' };
	}
	if (closeLines.length > 1) {
		return { ok: false, problem: 'duplicate-close' };
	}

	const closeLine = closeLines[0] as number;
	return { ok: true, openLine, closeLine };
}

/**
 * True when some line of `input` (after `trim()`) starts with the fence's
 * closing delimiter (`` ``` ``) — the guard `playgroundRun.ts` applies to the
 * user's test input BEFORE writing it into the note, so the plugin itself
 * never manufactures the `duplicate-close` ambiguity above (07-07, T-07-24
 * half B). Reuses `PLAYGROUND_FENCE_CLOSE` rather than a new backtick
 * literal — this is the one module allowed to know the delimiter's shape.
 *
 * Deliberately WIDER than the exact-equality check `findPlaygroundFence()`
 * uses: a `startsWith()` (not `===`) so it also catches the fence's own OPEN
 * line (`` ```pas-playground ``, which would create OPEN duplicity on the
 * next read) and any other code-block opening with a language qualifier
 * (`` ```python ``, etc.), not just a bare `` ``` `` line. A future
 * "simplification" that narrows this to the same exact equality as
 * `findPlaygroundFence()` would reopen the gap this guard exists to close —
 * do not unify the two.
 */
export function inputCollidesWithFence(input: string): boolean {
	return input.split('\n').some((line) => line.trim().startsWith(PLAYGROUND_FENCE_CLOSE));
}

/**
 * Rebuilds `sectionContent` with the fence's inner content (strictly between
 * the open and close lines) replaced by `newInput`, preserving the section
 * heading, the fence lines themselves, and any text before/after the fence
 * byte-for-byte. Throws, naming the offending problem, if the fence is
 * missing, duplicated, or unclosed — the caller is expected to have checked
 * `findPlaygroundFence()` first (or accepted this function's own internal
 * check); this function never repairs a broken fence by inference, same
 * discipline as `agentAnchors.ts`'s `replaceSectionContent()`.
 */
export function replaceFenceContent(sectionContent: string, newInput: string): string {
	const found = findPlaygroundFence(sectionContent);
	if (!found.ok) {
		throw new Error(`Cannot write playground input: fence ${found.problem}.`);
	}

	const lines = sectionContent.split('\n');
	const before = lines.slice(0, found.openLine + 1);
	const after = lines.slice(found.closeLine);
	const newLines = newInput === '' ? [] : newInput.split('\n');
	return [...before, ...newLines, ...after].join('\n');
}
