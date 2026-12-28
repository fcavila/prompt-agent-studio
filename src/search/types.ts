/**
 * Shared search types (Phase 4) — explicit exported interfaces, mirroring
 * the `RunPromptDeps`-style convention (`runPrompt.ts`) of typed shapes
 * instead of inline object literals. `ParsedQuery` is declared here already
 * (rather than only where it's first consumed) so Plan 04-03's tag/category
 * prefix parser can import it without re-declaring the shape.
 */

/** One indexed prompt note — the unit Fuse.js matches against (04-RESEARCH.md Pattern 3). */
export interface PromptSearchDoc {
	path: string;
	title: string;
	body: string;
	tags: string[];
	aliases: string[];
	category?: string;
	response: string;
	mtime: number;
}

/** One search result — the projection `PromptSearchModal` renders and acts on. */
export interface PromptMatch {
	path: string;
	title: string;
	category?: string;
	tags: string[];
	score?: number;
}

/** Parsed free-text query — `text` is the remaining free-text after `#tag`/`cat:Name` tokens are extracted (Plan 04-03 consumer). */
export interface ParsedQuery {
	tags: string[];
	category?: string;
	text: string;
}
