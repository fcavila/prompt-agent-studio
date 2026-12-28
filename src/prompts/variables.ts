/**
 * Pure `{{var}}` detection/substitution module (Phase 5, Plan 05-01,
 * D-01/D-02/D-03/D-12) — only a type from `'obsidian'`, same
 * "one input string / one output" philosophy already used by
 * `src/search/parseQuery.ts` and `src/storage/slugify.ts`.
 *
 * Security (T-05-01, Denial of Service): `VARIABLE_PATTERN` is a plain
 * negated character class (`[^\n]`) with a single non-greedy quantifier and
 * no nested quantifier — this shape cannot exhibit catastrophic regex
 * backtracking, so `detectVariables`/`substituteVariables` stay linear-time
 * even on adversarial input (see the ReDoS regression test in
 * `tests/variables.test.ts`).
 *
 * Name-equality contract (D-01/D-02): two variable names are considered "the
 * same" if and only if they are equal as plain JavaScript strings (UTF-16
 * code units) after trimming — there is NO Unicode normalization and NO case
 * folding. `{{Cliente}}` and `{{cliente}}` are therefore two distinct
 * variables, as are two names that differ only in Unicode normalization form
 * (precomposed vs. combining-accent). This is a deliberate simplicity
 * decision (CLAUDE.md "no speculative flexibility"), not an oversight, and
 * is pinned by a dedicated test.
 */

import type { TFile } from 'obsidian';

/** Non-catastrophic-backtracking: negated character class + non-greedy quantifier, no nesting (T-05-01). */
const VARIABLE_PATTERN = /\{\{([^\n]+?)\}\}/g;

export interface VariableSpec {
	name: string;
	/** From `{{name=default}}`. */
	defaultValue?: string;
	/** From `{{name|a|b}}`: the only values offered. */
	options: string[];
	/** From `{{[[Note]]}}`: the note whose text goes there. The name keeps the brackets. */
	link?: string;
}

/** Parses what sits between the braces: `name`, `name=default`, `name|a|b` or `name=a|a|b`. */
function parseSpec(inner: string): VariableSpec {
	const link = /^\s*\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]\s*$/.exec(inner)?.[1]?.trim();
	if (link) return { name: `[[${link}]]`, link, options: [] };
	const [head = '', ...rest] = inner.split('|');
	const equals = head.indexOf('=');
	const name = (equals === -1 ? head : head.slice(0, equals)).trim();
	const defaultValue = equals === -1 ? '' : head.slice(equals + 1).trim();
	const options = rest.map((option) => option.trim()).filter(Boolean);
	return { name, ...(defaultValue ? { defaultValue } : {}), options };
}

/**
 * Every variable in first-occurrence order, one entry per name (D-02). A
 * default or a list of options may be written at any occurrence; the first one
 * found wins. A name that is empty after trimming (`{{ }}`) is not a variable
 * (D-03) and stays literal in the text.
 */
export function parseVariables(promptBody: string): VariableSpec[] {
	const specs = new Map<string, VariableSpec>();
	for (const match of promptBody.matchAll(VARIABLE_PATTERN)) {
		const spec = parseSpec(match[1] ?? '');
		if (!spec.name) continue;
		const known = specs.get(spec.name);
		if (!known) {
			specs.set(spec.name, spec);
			continue;
		}
		known.defaultValue ??= spec.defaultValue;
		if (known.options.length === 0) known.options = spec.options;
	}
	return [...specs.values()];
}

/** What the user fills in. Linked notes fill themselves; see `linkedNotes`. */
export function detectVariables(promptBody: string): string[] {
	return parseVariables(promptBody).filter((spec) => !spec.link).map((spec) => spec.name);
}

export function linkedNotes(promptBody: string): Array<{ name: string; link: string }> {
	return parseVariables(promptBody).flatMap(({ name, link }) => (link ? [{ name, link }] : []));
}

/** The value a variable has before the user types anything; undefined when there is none. */
export function initialValue(spec: VariableSpec): string | undefined {
	return spec.defaultValue ?? spec.options[0];
}

/**
 * Substitutes every variable in a SINGLE `.replace()` pass. A name missing
 * from `values` takes its default, or the empty string (D-12: blank is valid,
 * never a literal `{{var}}` echo).
 *
 * Deliberately NOT a loop of per-name literal replacements: that would
 * re-scan the already-substituted output on every iteration, which would
 * re-substitute a value that itself contains `{{...}}`-shaped text (see the
 * regression test).
 */
export function substituteVariables(promptBody: string, values: Map<string, string>): string {
	const specs = new Map(parseVariables(promptBody).map((spec) => [spec.name, spec]));
	return promptBody.replace(VARIABLE_PATTERN, (fullMatch, inner: string) => {
		const spec = specs.get(parseSpec(inner).name);
		return spec ? (values.get(spec.name) ?? initialValue(spec) ?? '') : fullMatch;
	});
}

/** Names filled from what the user has open: the selected text and the note it belongs to. */
export const CONTEXT_VARIABLES = ['selection', 'note'] as const;

/** `'Continue'` on the Run entry point, `'Copy'` on the Copy entry point (UI-SPEC Copywriting Contract) — the only two confirm-button labels this modal ever renders. */
export type FillConfirmLabel = 'Continue' | 'Copy';

/** `sources` are the notes some value was taken from, so a private one is recognized. */
export type FilledValues = Map<string, string> & { sources?: TFile[] };

/**
 * The injected-modal seam (D-10) both orchestrators in this phase depend on
 * instead of constructing a `Modal` themselves — `copyPrompt.ts` (this plan)
 * and `runPrompt.ts` (Plan 05-02) import this type, not a concrete class, so
 * neither stays free of an `obsidian` import for its own sake while still
 * being fully unit-testable with a fake resolver. Resolving `undefined`
 * means the user cancelled (D-17): no write of any kind should follow.
 */
export type OpenFillModal = (
	names: string[],
	promptBody: string,
	confirmLabel: FillConfirmLabel
) => Promise<FilledValues | undefined>;
