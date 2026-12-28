/**
 * Pure query-prefix parser (Plan 04-03, Pattern 2) — extracts `#tag` and
 * `cat:Name` prefixes from the single free-text search field. D-01/D-07/D-08
 * lock the modal to ONE text field (no second filters UI), so this is where
 * "filter by tag or category" (PROMPT-02, success criterion 2) actually
 * lives. No `obsidian` import — same "one input string / one output"
 * philosophy already used by `src/storage/slugify.ts`.
 *
 * Security (T-04-03, V5 Input Validation): the query is treated purely as
 * data. Only two simple, non-catastrophic-backtracking regexes (`#(\S+)`,
 * `cat:(\S+)`) extract prefixes — the raw string is never executed,
 * interpolated, or evaluated (no `eval`, no dynamic `RegExp` built from user
 * input).
 *
 * `[ASSUMED]` — this exact prefix-parsing design is 04-RESEARCH.md's own
 * synthesis (Architecture Patterns, Pattern 2; Assumptions Log A1), not an
 * officially documented Obsidian/Fuse.js convention.
 *
 * Known limitation (IN-02, 04-REVIEW.md): TAG_PATTERN runs over the whole
 * string before CATEGORY_PATTERN and doesn't respect token boundaries, so a
 * category value containing `#` (e.g. `cat:Foo#Bar`) is fragmented into
 * `category: 'foo'` + `tags: ['bar']`. Low-probability input; documented as
 * a known parser trade-off rather than guarded against.
 */

import type { ParsedQuery } from './types';

const TAG_PATTERN = /#(\S+)/g;
const CATEGORY_PATTERN = /cat:(\S+)/i;

export function parseQuery(raw: string): ParsedQuery {
	const tags: string[] = [];
	let category: string | undefined;

	const withoutTags = raw.replace(TAG_PATTERN, (_match, tag: string) => {
		tags.push(tag.toLowerCase());
		return '';
	});

	const withoutCategory = withoutTags.replace(CATEGORY_PATTERN, (_match, cat: string) => {
		category = cat.toLowerCase();
		return '';
	});

	// Collapse whatever whitespace the prefix removal left behind (e.g. two
	// spaces where a prefix used to sit) and trim the edges.
	const text = withoutCategory.replace(/\s+/g, ' ').trim();

	return { tags, category, text };
}
