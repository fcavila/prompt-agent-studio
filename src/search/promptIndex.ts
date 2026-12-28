/**
 * In-memory prompt search index (D-07/D-08/D-11) — the single Fuse.js
 * instance that ranks every `type: prompt` note by title/body/tags/aliases/
 * response (D-07), built once in `main.ts`'s `onload()` (04-RESEARCH.md
 * Pattern 3/Pitfall 1 — never rebuilt per modal open) and handed to
 * `PromptSearchModal` as a plain dependency. `search()` itself decides the
 * D-11 empty-query fallback (all docs, most-recent-first via `TFile.stat.
 * mtime`, NOT the `updated` frontmatter field — Pitfall 2) so the modal
 * stays free of any ranking/ordering logic; Fuse.js is the only matching
 * engine (D-08), never `prepareFuzzySearch`/`FuzzySuggestModal`.
 *
 * Plan 04-03 extends `search()` with exact `#tag`/`cat:Name` filtering
 * (PROMPT-02 criterion 2, Pattern 2): `parseQuery()` extracts the prefixes
 * FIRST, the corpus is narrowed to exact (case-insensitive) tag/category
 * matches, and only THEN does any remaining free text run through Fuse —
 * filtering always restricts, it's never skipped/ignored (edge:empty).
 */

import Fuse from 'fuse.js';
import type { IFuseOptions } from 'fuse.js';
import type { App, TFile } from 'obsidian';
import { extractPromptBody, extractResponseText } from './noteParsing';
import { parseQuery } from './parseQuery';
import type { ParsedQuery, PromptMatch, PromptSearchDoc } from './types';

export const FUSE_OPTIONS: IFuseOptions<PromptSearchDoc> = {
	keys: [
		{ name: 'title', weight: 3 },
		{ name: 'body', weight: 2 },
		{ name: 'tags', weight: 1.5 },
		{ name: 'aliases', weight: 1.5 },
		{ name: 'response', weight: 1 },
	],
	includeScore: true,
	ignoreLocation: true, // body/response can be long — don't limit matching to Fuse's default ~60-char window
	minMatchCharLength: 2,
	threshold: 0.4,
};

/**
 * CR-01 (04-REVIEW.md): raw `metadataCache` frontmatter is NOT normalized —
 * Obsidian itself only guarantees array form through
 * `parseFrontMatterTags()`/`parseFrontMatterAliases()`. A user-typed
 * `tags: prompt` (single string) or a blanked Properties field (`null`) is
 * legitimate YAML, and an unguarded cast made `matchesFilter()` throw
 * `doc.tags.map is not a function` inside the debounce timeout, hanging the
 * modal's suggestion Promise for the whole vault. Mirror Obsidian's own
 * normalization: array kept (strings only), single string comma-split, else [].
 */
function toStringArray(value: unknown): string[] {
	if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
	if (typeof value === 'string')
		return value
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
	return [];
}

/**
 * CR-01 (04-REVIEW.md, 2026-07-24): mirrors `toStringArray()`'s normalization
 * contract for `category` — raw `metadataCache` frontmatter guarantees
 * nothing beyond valid YAML, so `category: 123` (unquoted number) or any
 * other non-string shape must never leak into `PromptSearchDoc.category`
 * as-is, since `matchesFilter()` unconditionally calls `.toLowerCase()` on it.
 */
function toOptionalString(value: unknown): string | undefined {
	if (typeof value === 'string') return value;
	if (value === null || value === undefined) return undefined;
	if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
	// último recurso — nunca deixa um valor não-string vazar como está. Objeto e lista
	// viram JSON, que mostra o conteúdo; String() daria '[object Object]'.
	return JSON.stringify(value);
}

export class PromptIndex {
	private fuse: Fuse<PromptSearchDoc>;
	private docs: PromptSearchDoc[] = [];

	constructor(private app: App) {
		this.fuse = new Fuse(this.docs, FUSE_OPTIONS);
	}

	/**
	 * Builds the index once from every `type: prompt` note in the vault
	 * (Pitfall 1 — call once in `onload()`, never inside the modal's
	 * `onOpen()`). Per-note try/catch (WR-02, same isolation contract as
	 * `backfillCategory`): one unreadable note must not reject the whole
	 * build — `onload()` awaits this without a guard, so a rejection here
	 * would abort plugin load before the incremental-index event listeners
	 * are even registered.
	 */
	async buildInitial(): Promise<void> {
		const files = this.app.vault.getMarkdownFiles().filter((f) => this.isPromptFile(f));
		const docs = await Promise.all(
			files.map(async (f) => {
				try {
					return await this.toDoc(f);
				} catch (error) {
					console.error(`Prompt and Agent Studio: failed to index ${f.path}`, error);
					return null;
				}
			})
		);
		this.docs = docs.filter((d): d is PromptSearchDoc => d !== null);
		this.fuse = new Fuse(this.docs, FUSE_OPTIONS);
	}

	/**
	 * Incremental index maintenance (Plan 04-04, RESEARCH.md Pattern 3 /
	 * Pitfall 1) — keeps both `this.fuse` (free-text ranking) and
	 * `this.docs` (the tag/category exact-filter + D-11 recency-fallback
	 * source `search()` reads directly, added by Plan 04-03) in sync.
	 * RESEARCH.md's Pattern 3 sketch only mutated `fuse`; updating just that
	 * would leave `#tag`/`cat:` filtering and the empty-query listing stale
	 * after every vault create/edit/delete/rename event. Remove-then-add by
	 * path (rather than a blind push) is what makes upserting an
	 * already-indexed note idempotent — reindexing the same note N times
	 * still leaves exactly one doc for it (edge:idempotency).
	 */
	async upsert(file: TFile): Promise<void> {
		if (!this.isPromptFile(file)) {
			this.remove(file.path);
			return;
		}
		const doc = await this.toDoc(file);
		this.docs = this.docs.filter((d) => d.path !== doc.path);
		this.docs.push(doc);
		this.fuse.remove((d) => d.path === doc.path);
		this.fuse.add(doc);
	}

	/** Removes a note from both `docs` and `fuse` by path (vault delete/rename-away). */
	remove(path: string): void {
		this.docs = this.docs.filter((d) => d.path !== path);
		this.fuse.remove((d) => d.path === path);
	}

	/**
	 * D-11: a genuinely empty query (no #tag/cat: filter AND no free text)
	 * returns every indexed doc ordered by `mtime` desc, tie-broken by `path`
	 * for deterministic, repeat-call-stable ordering (edge:ordering).
	 *
	 * Plan 04-03: `parseQuery()` runs first. If it extracted a tag/category
	 * filter, the corpus is narrowed to exact (case-insensitive) matches
	 * BEFORE anything else — an unmatched filter yields `[]`, never "all
	 * docs" (edge:empty, filter restricts rather than being ignored). Any
	 * remaining free text is then matched with Fuse — over the full index
	 * when there was no filter (unchanged D-07/D-08 behavior), or over just
	 * the filtered candidates (a scoped Fuse instance, so FUSE_OPTIONS'
	 * per-field weights still apply) when there was one.
	 */
	search(rawQuery: string): PromptMatch[] {
		const parsed = parseQuery(rawQuery);
		const hasFilter = parsed.tags.length > 0 || parsed.category !== undefined;

		if (!hasFilter && !parsed.text) {
			return this.sortByRecency(this.docs).map((doc) => this.toMatch(doc));
		}

		if (!hasFilter) {
			return this.fuse.search(parsed.text).map((result) => this.toMatch(result.item, result.score));
		}

		const candidates = this.docs.filter((doc) => this.matchesFilter(doc, parsed));

		if (!parsed.text) {
			return this.sortByRecency(candidates).map((doc) => this.toMatch(doc));
		}

		const scopedFuse = new Fuse(candidates, FUSE_OPTIONS);
		return scopedFuse.search(parsed.text).map((result) => this.toMatch(result.item, result.score));
	}

	/**
	 * Exact tag/category match. Unicode normalization decision (edge:encoding
	 * must_haves backstop): comparison is plain `.toLowerCase()` on both
	 * sides — deliberately NOT `.normalize('NFC')` — so NFC vs NFD forms of
	 * the same accented grapheme (e.g. "Café") are NOT guaranteed to compare
	 * equal here. Documented, not silently assumed; revisit if real-vault
	 * category/tag values turn out to mix normalization forms.
	 */
	private matchesFilter(doc: PromptSearchDoc, parsed: ParsedQuery): boolean {
		const docTags = doc.tags.map((tag) => tag.toLowerCase());
		const tagsMatch = parsed.tags.every((tag) => docTags.includes(tag));
		const categoryMatch = parsed.category === undefined || (doc.category ?? '').toLowerCase() === parsed.category;
		return tagsMatch && categoryMatch;
	}

	private sortByRecency(docs: PromptSearchDoc[]): PromptSearchDoc[] {
		return [...docs].sort((a, b) => (b.mtime !== a.mtime ? b.mtime - a.mtime : a.path.localeCompare(b.path)));
	}

	private isPromptFile(file: TFile): boolean {
		return this.app.metadataCache.getFileCache(file)?.frontmatter?.type === 'prompt';
	}

	private async toDoc(file: TFile): Promise<PromptSearchDoc> {
		const raw = await this.app.vault.cachedRead(file);
		const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
		return {
			path: file.path,
			title: file.basename,
			body: extractPromptBody(raw),
			tags: toStringArray(fm.tags),
			aliases: toStringArray(fm.aliases),
			category: toOptionalString(fm.category),
			response: extractResponseText(raw),
			mtime: file.stat.mtime,
		};
	}

	private toMatch(doc: PromptSearchDoc, score?: number): PromptMatch {
		return { path: doc.path, title: doc.title, category: doc.category, tags: doc.tags, score };
	}
}
