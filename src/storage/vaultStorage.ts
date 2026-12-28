import { App, normalizePath, stringifyYaml, TFile, TFolder } from 'obsidian';
import { errorText, t } from '../i18n';
import { readNote } from './readNote';

/** Thrown by `upsertNote()` when the target exists on disk but the vault index has not caught up yet. */
export const NOT_INDEXED_ERROR = 'changelog-not-indexed';

/**
 * Single chokepoint for every vault write in the plugin. `main.ts` and any
 * other future caller MUST route all `app.vault.*`/`app.fileManager.*`
 * calls through this class — never call them directly elsewhere.
 *
 * IMPORTANT — frontmatter lossiness (RESEARCH.md Pitfall 1): every call to
 * `FileManager.processFrontMatter()` below fully re-serializes a note's
 * YAML frontmatter block via Obsidian's internal `js-yaml`. This is an
 * acknowledged, permanent Obsidian design tradeoff (confirmed by Obsidian
 * lead dev Licat) — it does NOT preserve pre-existing YAML comments, quote
 * style, or inline-array formatting on any note it touches. Safe here
 * because this plugin is the sole author of the notes it manages.
 *
 * Phase 6 addition (06-02): `editBodyAndFrontMatter()` below exists
 * specifically to satisfy D-16 — body and frontmatter written in ONE
 * atomic operation, generating a single `modify` event, rather than the
 * two sequential writes that `editContent()` + `updateFrontMatter()` would
 * otherwise require. It reuses the exact same `getFrontMatterInfo`/
 * `parseYaml`/`stringifyYaml` module functions Obsidian's own
 * `processFrontMatter()` uses internally, preserving the T-01-02
 * never-string-splice-YAML mitigation.
 */
export class VaultStorage {
	constructor(private app: App) {}

	/**
	 * Creates `folderPath` if (and only if) nothing already exists there
	 * (Pattern 3 — `Vault.create()` does not create missing parents).
	 *
	 * Contract after this plan (04-08, G-04-1): once this method resolves,
	 * the folder exists — full stop. The index guard below (`getAbstractFileByPath`)
	 * is kept as the fast path because it's correct in the overwhelmingly
	 * common case and avoids a filesystem round-trip, but it can NEVER be
	 * authoritative on its own: `getAbstractFileByPath()` reads the vault's
	 * in-memory file index, which is empty during a cold start, while
	 * `createFolder()` goes to the adapter, which reads the real filesystem.
	 * The two can disagree, and the adapter always wins. This is the exact
	 * defect G-04-1 traced back to: a cold-start index miss caused
	 * `createFolder()` to be called on a folder that already existed on
	 * disk, `onload()`'s rejection propagated up, and the Obsidian runtime
	 * marked `Plugin failure` — aborting the load before `loadCSS()` ever
	 * ran. The catch below re-arbitrates via `vault.adapter.exists()` (the
	 * filesystem-side oracle) instead of trusting the index a second time.
	 */
	async ensureFolder(folderPath: string): Promise<void> {
		const normalized = normalizePath(folderPath);
		const existing = this.app.vault.getAbstractFileByPath(normalized);
		if (existing) {
			return;
		}
		try {
			await this.app.vault.createFolder(normalized);
		} catch (error) {
			// Do not match on the error message — the string Obsidian's adapter
			// throws is not part of any public contract. Confirming the
			// postcondition independently via the adapter is both stricter and
			// message-independent.
			if (await this.app.vault.adapter.exists(normalized)) {
				return;
			}
			throw error;
		}
	}

	/**
	 * Creates a new note at `folder/slug.md`, guarding the parent folder and
	 * refusing to silently overwrite an existing file at that path (Pitfall
	 * 3), then applies the initial Properties object via the atomic,
	 * object-based `FileManager.processFrontMatter()` (never string-spliced
	 * raw YAML — see class doc comment and threat T-01-02).
	 */
	async createNote<T extends object>(
		folder: string,
		slug: string,
		body: string,
		buildFrontmatter: () => T
	): Promise<TFile> {
		await this.ensureFolder(folder);

		const normalizedFolder = normalizePath(folder);
		const path = normalizePath(`${normalizedFolder}/${slug}.md`);

		if (this.app.vault.getAbstractFileByPath(path)) {
			throw new Error(t('create.collision', { path }));
		}

		const file = await this.app.vault.create(path, body);

		try {
			await this.app.fileManager.processFrontMatter(file, (fm) => {
				Object.assign(fm, buildFrontmatter());
			});
		} catch (error) {
			// processFrontMatter can throw YAMLParseError on malformed existing
			// frontmatter (RESEARCH.md Pattern 2). Roll back the partially-created
			// file so a retry with the same title doesn't permanently fail with
			// "already exists" (CR-01) — surface a clear error rather than
			// leaving the caller with an ambiguous, unrecoverable failure.
			await this.app.fileManager.trashFile(file).catch(() => {
				/* best-effort cleanup */
			});
			throw new Error(
				`Failed to write frontmatter for ${path}: ${errorText(error)}`
			);
		}

		return file;
	}

	/**
	 * Atomic body edit via `Vault.process()` — the read-modify-write wrapper
	 * that Obsidian core provides specifically to prevent the stale-read-
	 * then-overwrite race that the non-atomic direct-write Vault method is
	 * prone to (success criterion 3). That non-atomic method must never
	 * appear in this codebase; `fn` receives the true current content, never
	 * stale data.
	 */
	async editContent(file: TFile, fn: (data: string) => string): Promise<void> {
		await this.app.vault.process(file, fn);
	}

	/**
	 * Edits the frontmatter of an ALREADY-EXISTING note — the chokepoint
	 * `createNote()` lacks, since it only ever writes the initial Properties
	 * object for a brand-new file. Routes through the same atomic,
	 * object-based `FileManager.processFrontMatter()` used above (D-06
	 * category backfill, and any future post-creation frontmatter edit).
	 */
	async updateFrontMatter(file: TFile, mutate: (fm: Record<string, unknown>) => void): Promise<void> {
		await this.app.fileManager.processFrontMatter(file, mutate);
	}

	/** Creates a plain file with exactly `content`. Refuses to replace an existing one. */
	async createFile(folder: string, fileName: string, content: string): Promise<TFile> {
		await this.ensureFolder(folder);
		const path = normalizePath(`${folder}/${fileName}`);
		if (this.app.vault.getAbstractFileByPath(path)) throw new Error(t('create.collision', { path }));
		return this.app.vault.create(path, content);
	}

	/**
	 * Create-or-edit for a note this plugin does NOT exclusively own (the
	 * external changelog: humans write its `## Histórico`, the plugin only its
	 * stamp block). That is why it never goes through `editBodyAndFrontMatter()`
	 * or `processFrontMatter()`: both re-serialize the whole YAML block (see the
	 * class doc comment), which is only safe on notes the plugin alone writes.
	 * Here the file is edited as plain text through the atomic `Vault.process()`.
	 *
	 * - Indexed `TFile` → `vault.process(file, edit)`.
	 * - Indexed `TFolder` at that path → throws.
	 * - Not indexed, but present on disk (created seconds ago by a person or a
	 *   script, before the index caught up) → throws `NOT_INDEXED_ERROR`. Never
	 *   `create()` over it: that would either fail or overwrite a hand-written
	 *   history. The caller keeps its snapshot and retries on the next edit.
	 * - Absent → `vault.create(path, edit(buildInitial()))`, one single write.
	 */
	async upsertNote(path: string, buildInitial: () => string, edit: (content: string) => string): Promise<void> {
		const normalized = normalizePath(path);
		const existing = this.app.vault.getAbstractFileByPath(normalized);
		if (existing instanceof TFile) {
			await this.app.vault.process(existing, edit);
			return;
		}
		if (existing instanceof TFolder) {
			throw new Error(t('changelog.folderInTheWay', { path: normalized }));
		}
		if (await this.app.vault.adapter.exists(normalized)) {
			throw new Error(NOT_INDEXED_ERROR);
		}
		const slash = normalized.lastIndexOf('/');
		if (slash > 0) {
			await this.ensureFolder(normalized.slice(0, slash));
		}
		await this.app.vault.create(normalized, edit(buildInitial()));
	}

	/**
	 * Edits body AND frontmatter of an already-existing note in a SINGLE
	 * `Vault.process()` call (D-16) — the atomic write that
	 * `editContent()` + `updateFrontMatter()` cannot provide together, since
	 * those are two separate operations generating two separate `modify`
	 * events. Order of operations inside the callback: parse the existing
	 * frontmatter block (if any) via `getFrontMatterInfo`/`parseYaml`, hand
	 * it to `mutateFrontMatter` for in-place mutation, then slice the body
	 * out from `info.contentStart` (never a hand-rolled regex — this is
	 * what prevents a literal `---` line inside the body from being
	 * mistaken for a second frontmatter delimiter, T-06-08) and hand THAT
	 * to `editBody`. `editBody` therefore always receives the body with the
	 * frontmatter block and its delimiters already stripped. The two
	 * results are reassembled and returned as the new file content.
	 */
	async editBodyAndFrontMatter(
		file: TFile,
		editBody: (body: string) => string,
		mutateFrontMatter: (fm: Record<string, unknown>) => void
	): Promise<void> {
		await this.app.vault.process(file, (raw) => {
			const { frontmatter: fm, body } = readNote(raw);
			mutateFrontMatter(fm);
			const newBody = editBody(body);

			return `---\n${stringifyYaml(fm)}---\n${newBody}`;
		});
	}
}
