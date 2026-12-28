/**
 * External Filesystem Layer (Phase 8, AGENT-04) — the ONLY module in this
 * plugin that reads or writes a path OUTSIDE the vault, for every target in
 * `src/targets/`, not just the Claude Code one it was born for. Parallel to, and
 * never imported by, `src/storage/vaultStorage.ts`: that chokepoint only
 * knows how to write inside the Obsidian-indexed vault (`Vault.process()`/
 * `FileManager.processFrontMatter()` have no meaning for an arbitrary OS
 * path). This module is the analogous chokepoint for the sync target file.
 *
 * `fs`/`path`/`crypto` imports MUST stay lazy (inside each function body),
 * never top-level — same discipline as `src/settings/secretStore.ts`. The `Platform.isDesktopApp` gate is the
 * CALLER's responsibility (`targets/applySync.ts`), not this module's —
 * this file has no `obsidian` import, and is
 * independently unit-testable against a real filesystem, same discipline as
 * `src/storage/slugify.ts`.
 *
 * Phase 8, Plan 08-04: this module is now also the owner of the divergence
 * DECISION (`hasDiverged`/`getUsableMark`), not just the filesystem
 * primitives that feed it. The mark comes from `data.json` (the plugin's own
 * settings — one source), the hash comes from a real read of the disk (the
 * other source) — two sources, one decision, kept in the same file so the
 * fast-path/authority split (D-10) can never drift from the primitives it
 * reads.
 */

import type { ClaudeCodeSyncMark } from '../settings/settingsSchema';

export type SyncFolderCheck =
	| { ok: true; folder: string }
	| { ok: false; reason: 'not-configured' | 'missing' | 'not-a-directory'; folder: string };

/**
 * D-02: the destination folder must be configured, exist, and be a
 * directory — this function NEVER creates anything. A typo in the Settings
 * string must surface as a named refusal, not scattered garbage on disk.
 */
export function checkSyncFolder(folder: string): SyncFolderCheck {
	const trimmed = folder.trim();
	if (!trimmed) {
		return { ok: false, reason: 'not-configured', folder: trimmed };
	}

	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const fs = require('fs') as typeof import('fs');
	if (!fs.existsSync(trimmed)) {
		return { ok: false, reason: 'missing', folder: trimmed };
	}
	if (!fs.statSync(trimmed).isDirectory()) {
		return { ok: false, reason: 'not-a-directory', folder: trimmed };
	}
	return { ok: true, folder: trimmed };
}

/**
 * T-8-01: defense in depth on top of `slugify()` (which already strips
 * `..`/path separators). Resolves `relativePath` to an absolute path and
 * refuses if it doesn't land strictly inside the resolved folder.
 */
export function resolveTargetPath(
	folder: string,
	relativePath: string
): { ok: true; path: string } | { ok: false; reason: 'outside-folder' } {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const path = require('path') as typeof import('path');
	const resolvedFolder = path.resolve(folder);
	const target = path.resolve(resolvedFolder, relativePath);
	if (!target.startsWith(resolvedFolder + path.sep)) {
		return { ok: false, reason: 'outside-folder' };
	}
	return { ok: true, path: target };
}

export function readTargetFile(targetPath: string): { exists: boolean; content?: string; mtimeMs?: number } {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const fs = require('fs') as typeof import('fs');
	if (!fs.existsSync(targetPath)) {
		return { exists: false };
	}
	const stat = fs.statSync(targetPath);
	return { exists: true, content: fs.readFileSync(targetPath, 'utf8'), mtimeMs: stat.mtimeMs };
}

export function hashContent(content: string): string {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const { createHash } = require('crypto') as typeof import('crypto');
	return createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Atomic write (Pattern 4): writes to a tmp file in the SAME directory as
 * `requestedPath`, then `renameSync`s over the final path — `rename()` is
 * atomic on the same filesystem, so the Claude Code file watcher (which
 * reloads a subagent within seconds of any change to `.claude/agents/`)
 * never observes a half-written file. On any failure the tmp file is
 * best-effort removed and the error is RE-THROWN — this module never emits
 * a `Notice`; the orchestrator (`targets/applySync.ts`) is the layer that
 * has `Notice` access and turns this throw into a named `write-failed`
 * refusal (T-8-05, RESEARCH.md Pitfall 2 — Windows can EPERM/EBUSY a rename
 * over a file another process has open).
 *
 * Returns the post-write `mtimeMs` so the caller can record the D-11 sync
 * mark without a second, redundant `stat()` call.
 */
export function writeTargetFileAtomically(requestedPath: string, content: string): number {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const fs = require('fs') as typeof import('fs');
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const path = require('path') as typeof import('path');
	// Renaming over a link would replace it with a plain file and leave the linked file stale.
	const targetPath = fs.existsSync(requestedPath) ? fs.realpathSync(requestedPath) : requestedPath;
	const dir = path.dirname(targetPath);
	const tmpPath = path.join(dir, `.${path.basename(targetPath)}.tmp-${Date.now()}`);
	// R-1 (08-SECURITY.md Residual Observations, closed 2026-07-28): the write
	// itself is INSIDE the try, not just the rename. A partial write (ENOSPC,
	// EIO) is a failure too, and with `writeFileSync` outside the try its
	// half-written tmp file survived — contradicting this function's own
	// contract that no orphan temp file is ever left behind, on success or
	// failure. `rmSync({ force: true })` is a no-op when the write failed
	// before creating anything, so the cleanup is safe for both shapes.
	try {
		fs.writeFileSync(tmpPath, content, 'utf8');
		fs.renameSync(tmpPath, targetPath);
	} catch (error) {
		fs.rmSync(tmpPath, { force: true });
		throw error;
	}
	return fs.statSync(targetPath).mtimeMs;
}

const lazyFs = () =>
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	require('fs') as typeof import('fs');
const lazyPath = () =>
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	require('path') as typeof import('path');

/** Creates the one subfolder a skill lives in. Never the configured folder itself: that one must already exist. */
export function ensureItemFolder(folder: string, targetPath: string): void {
	const path = lazyPath();
	const parent = path.dirname(targetPath);
	const fs = lazyFs();
	if (path.dirname(parent) === path.resolve(folder) && !fs.existsSync(parent)) fs.mkdirSync(parent);
}

/** Where `targetPath` sits inside `folder`, with `/`, or null when it is elsewhere. */
export function relativeTo(folder: string, targetPath: string): string | null {
	const path = lazyPath();
	const relative = path.relative(path.resolve(folder), targetPath);
	if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
	return relative.split(path.sep).join('/');
}

/** Obsidian does not show what is in a folder whose name starts with a dot, such as `.claude`. */
export function isVisibleIn(vault: string, folder: string): boolean {
	const path = lazyPath();
	const relative = path.relative(path.resolve(vault), path.resolve(folder));
	return !path.isAbsolute(relative) && !relative.split(path.sep).some((part) => part.startsWith('.'));
}

/** Compared ignoring case: on Windows and macOS those are one file. */
export function isSamePath(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

export type InstructionPathCheck =
	| { ok: true; path: string }
	| { ok: false; reason: 'notAbsolute' | 'notMarkdown' | 'noFolder' | 'isFolder' };

/** The file may not exist yet, but its folder must. */
export function checkInstructionPath(input: string): InstructionPathCheck {
	const fs = lazyFs();
	const path = lazyPath();
	if (!path.isAbsolute(input)) return { ok: false, reason: 'notAbsolute' };
	const resolved = path.resolve(input);
	if (!/\.(md|mdc)$/i.test(resolved)) return { ok: false, reason: 'notMarkdown' };
	if (!fs.existsSync(path.dirname(resolved))) return { ok: false, reason: 'noFolder' };
	if (fs.statSync(resolved, { throwIfNoEntry: false })?.isDirectory()) return { ok: false, reason: 'isFolder' };
	return { ok: true, path: resolved };
}

/** Files directly in `folder` and one level below it, as `/`-separated relative paths. */
export function listFiles(folder: string): string[] {
	const fs = lazyFs();
	const path = lazyPath();
	const found: string[] = [];
	for (const entry of fs.readdirSync(folder)) {
		if (entry.startsWith('.')) continue;
		const full = path.join(folder, entry);
		const stat = fs.statSync(full, { throwIfNoEntry: false });
		if (stat?.isFile()) found.push(entry);
		if (!stat?.isDirectory()) continue;
		for (const child of fs.readdirSync(full)) {
			if (fs.statSync(path.join(full, child), { throwIfNoEntry: false })?.isFile()) found.push(`${entry}/${child}`);
		}
	}
	return found.sort();
}

const MAX_LISTED_FILES = 300;

/** Every file under `folder`, `/`-separated. Links are listed, not followed. `complete` is false when there were too many. */
export function listTree(folder: string): { files: string[]; complete: boolean } {
	const fs = lazyFs();
	const path = lazyPath();
	const files: string[] = [];
	const pending = [''];
	let visited = 0;
	for (let inside = pending.pop(); inside !== undefined; inside = pending.pop()) {
		if (++visited > MAX_LISTED_FILES) return { files, complete: false };
		for (const entry of fs.readdirSync(path.join(folder, inside), { withFileTypes: true })) {
			const relative = inside ? `${inside}/${entry.name}` : entry.name;
			if (entry.isDirectory()) pending.push(relative);
			else if (files.length < MAX_LISTED_FILES) files.push(relative);
			else return { files, complete: false };
		}
	}
	return { files: files.sort(), complete: true };
}

/** The text of a file, or `undefined` when it is a link, too large to inspect, or not text. */
export function readSmallText(targetPath: string, maxBytes: number): string | undefined {
	const fs = lazyFs();
	const stat = fs.lstatSync(targetPath);
	if (!stat.isFile() || stat.size > maxBytes) return undefined;
	const text = fs.readFileSync(targetPath, 'utf8');
	return text.includes('\0') ? undefined : text;
}

export function folderNameOf(targetPath: string): string {
	return lazyPath().dirname(targetPath);
}

/** A folder inside the user's home, when it exists. */
export function existingHomeFolder(relativePath: string): string | undefined {
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see file doc comment
	const os = require('os') as typeof import('os');
	const folder = lazyPath().join(os.homedir(), ...relativePath.split('/'));
	return lazyFs().statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? folder : undefined;
}

/**
 * Deletes one file the plugin itself wrote; the caller has already checked its
 * content and asked the user. A skill's own folder goes too, but only when
 * nothing else is left in it.
 */
export function removeTargetFile(targetPath: string, folder?: string): void {
	const fs = lazyFs();
	const path = lazyPath();
	fs.rmSync(targetPath);
	if (folder === undefined) return;
	const parent = path.dirname(targetPath);
	if (path.dirname(parent) === path.resolve(folder) && fs.readdirSync(parent).length === 0) fs.rmdirSync(parent);
}

/**
 * T-8-16: a mark only authorizes the divergence decision (`hasDiverged`
 * below) when the `targetPath` IT stored is exactly the freshly-resolved
 * target passed in here. Renaming a note changes its slug (D-07), and
 * therefore changes the target file — the OLD file's mark must never
 * authorize a silent overwrite of a DIFFERENT file just because it happens
 * to share a note path key. Returns `undefined` for a missing entry and for
 * a `targetPath` mismatch alike — the caller (`hasDiverged`) treats both as
 * "no usable mark" (D-13), a single rule instead of two.
 */
export function getUsableMark(
	marks: Record<string, ClaudeCodeSyncMark>,
	notePath: string,
	targetPath: string
): ClaudeCodeSyncMark | undefined {
	const mark = marks[notePath];
	if (mark === undefined || mark.targetPath !== targetPath) {
		return undefined;
	}
	return mark;
}

/**
 * True unless the content is exactly what the plugin last wrote there. No mark
 * means there is no way to prove that (D-13). The modification time is never
 * consulted: a restore, a copy or a second edit within the same clock tick
 * keeps it, and trusting it let such an edit be overwritten without asking.
 */
export function hasDiverged(mark: ClaudeCodeSyncMark | undefined, content: string): boolean {
	return mark === undefined || hashContent(content) !== mark.hash;
}
