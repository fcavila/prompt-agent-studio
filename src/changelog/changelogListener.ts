/**
 * D-13 orchestrator — the real, non-deterministic half of the changelog
 * cycle (`vault.on('modify')` timing, per-path debounce, and the two-layer
 * D-11 write-loop guard) that wires the pure `changelogDiff.ts`/
 * `changelogEntry.ts` modules (Plan 06-04) to
 * `VaultStorage.editBodyAndFrontMatter()` (Plan 06-02, D-16 — entry +
 * `updated` in one write). `src/main.ts` (Plan 06-05 Task 2) registers a
 * single `vault.on('modify')` listener that filters to `type: agent` notes
 * and calls `schedule()`; every decision this module doesn't own (diff,
 * format, insert, anchor location) is delegated to the pure modules, never
 * reimplemented here.
 *
 * D-10 — debounce: `CHANGELOG_DEBOUNCE_MS = 4000`, comfortably above
 * Obsidian's own ~2s internal editor autosave debounce
 * (06-RESEARCH.md Pitfall 2).
 *
 * D-11 — two-layer write-loop guard:
 *   Layer 1 (`inFlight`, best-effort, widened 06-07/WR-02): covers the
 *   ENTIRE `handleSettled()` call — read, parse, diff, and write — not just
 *   the write step. `inFlight.add(filePath)` happens before the function's
 *   first `await`, and a `finally` releases it on every exit path, so a
 *   reentrant call for the same path arriving anywhere during that window is
 *   discarded immediately rather than independently reading/diffing the same
 *   stale baseline (which would have produced a duplicate entry). Still
 *   best-effort, not the real guarantee: Obsidian does not guarantee the
 *   `modify` event fired by this plugin's own write arrives before that
 *   write's own Promise resolves and releases the guard — a reentrant call
 *   can, in a pathological timing, still slip past this layer entirely.
 *   Layer 2 (`diffSnapshots` returning `[]`, the real guarantee): the write
 *   loop terminates regardless of layer 1's timing, because a settled
 *   observation whose comparable content matches the last-saved snapshot
 *   is never written. This layer must never be removed under the belief
 *   that layer 1 alone is sufficient.
 *
 * D-12 — comparison scope: excludes exactly the changelog region (rewritten
 * on every plugin write) and the `updated` Property (also touched by every
 * write, D-16) — see `changelogDiff.ts`'s own doc comment for the full
 * rationale; this module only calls `buildComparableSnapshot`, it never
 * reimplements the scope.
 *
 * D-16 — the changelog entry and the `updated` Property are written in the
 * SAME `VaultStorage.editBodyAndFrontMatter()` call, never two sequential
 * writes (which would generate two `modify` events). With
 * `changelogTarget: 'external'` D-16 holds vacuously: the agent note receives
 * NO write at all — the stamp goes to `<changelogFolder>/<basename>-changelog.md`
 * (`externalChangelog.ts`) through `VaultStorage.upsertNote()`, and `updated`
 * is not touched. Failures there (folder setting empty, malformed stamp
 * block, file on disk but not yet indexed) raise one Notice per path and
 * never advance the snapshot, so the same change is retried on the next
 * settled edit (D-18: verify, never discard).
 *
 * D-20 — deliberately NO attempt to distinguish a local edit from one that
 * arrived via OneDrive sync: no `stat.mtime` comparison, no `workspace`
 * query anywhere in this module. A `modify` event is a `modify` event
 * regardless of origin; layer 2 already guarantees nothing is recorded
 * without a real content change, so the worst case of treating every
 * origin identically is one extra (truthful) entry, never a loop.
 *
 * Note on `type: agent` filtering (D-13, revised 06-07 gap closure/DL-03):
 * this is now a TWO-LEVEL filter, not a single one. `main.ts`'s
 * `vault.on('modify')` handler stays the cheap, fast-path filter — it reads
 * `metadataCache.getFileCache()` BEFORE ever calling `schedule()`, and
 * discards a note whenever the cache authoritatively says "not an agent"
 * (either a different `type`, or a processed file with no frontmatter at
 * all). But a genuine cache-miss (the cache hasn't processed the file yet)
 * is forwarded here instead of being discarded — because discarding it would
 * silently drop a real user edit (06-VERIFICATION.md truth 3 / D-18: the
 * changelog has no poda, so the desempate goes to "verify", never "discard").
 * `handleSettled()` below is therefore the AUTHORITY of last resort: it
 * parses the note's real frontmatter and refuses (no write, no Notice, no
 * snapshot seed) any note whose `type` isn't `'agent'`, positioned
 * deliberately BEFORE `parseAgentSections()` — a `type: prompt` note has no
 * anchors at all, and would otherwise trip the D-08 broken-anchor Notice.
 *
 * Rename vs. delete (06-09 gap closure, CR-01): the per-path state below
 * (`debouncers`, `snapshots`, `warned`) has TWO sibling exit functions, not
 * one, and they are deliberately asymmetric. `forgetPath()` DISCARDS — the
 * correct behavior for a real `delete`, where the path is gone and any
 * pending edit for it is moot. `renamePath()` MIGRATES the same state to the
 * new path and DRAINS (never cancels) any pending debounced call, because a
 * rename is not a deletion: the user's edit is still real and still belongs
 * in the note's history, just under a new path. Treating a rename like a
 * delete is exactly the bug CR-01 describes — it silently drops a real edit,
 * violating the "verify, never discard" tie-break this module documents
 * above (D-18: the changelog has no poda, so it must never lose a change the
 * plugin already observed).
 */

import { Notice, normalizePath, debounce, TFile } from 'obsidian';
import type { App, Debouncer } from 'obsidian';
import type { VaultStorage } from '../storage/vaultStorage';
import { NOT_INDEXED_ERROR } from '../storage/vaultStorage';
import type { AgentSectionId, AgentSectionRegion } from '../agents/agentAnchors';
import { parseAgentSections } from '../agents/agentAnchors';
import type { ComparableSnapshot } from '../agents/changelogDiff';
import { buildComparableSnapshot, diffSnapshots } from '../agents/changelogDiff';
import { formatChangelogEntry, insertChangelogEntry } from '../agents/changelogEntry';
import {
	buildExternalChangelogSkeleton,
	externalChangelogPath,
	insertExternalChangelogEntry,
} from '../agents/externalChangelog';
import type { PluginSettings } from '../settings/settingsSchema';
import { errorText, t } from '../i18n';
import { readProperty } from '../storage/properties';
import { readNote } from '../storage/readNote';

/** D-10 (Claude's discretion, locked in 06-05-PLAN.md `<decisions_locked_here>`). */
export const CHANGELOG_DEBOUNCE_MS = 4000;

export type ChangelogSettingsView = Pick<PluginSettings, 'changelogTarget' | 'changelogFolder'>;

export interface ChangelogRecorderDeps {
	app: App;
	vaultStorage: VaultStorage;
	debounceMs?: number;
	/**
	 * Read on every settled edit, never captured once: `main.ts` creates the
	 * recorder BEFORE `loadSettings()` resolves, and a change in the settings
	 * tab must take effect without reloading the plugin. Absent → `'note'`.
	 */
	getSettings?: () => ChangelogSettingsView;
}

export interface ChangelogRecorder {
	/** Records the note's current content as the baseline, if it has none yet. Never writes. */
	seed(file: TFile): Promise<void>;
	schedule(file: TFile): void;
	handleSettled(file: TFile): Promise<void>;
	flushPending(): void;
	forgetPath(path: string): void;
	renamePath(oldPath: string, newFile: TFile): void;
}

/** Same 'YYYY-MM-DD HH:mm' shape `runPrompt.ts`'s own `formatTimestamp()` uses — reused verbatim, not reimplemented. */
function timestampNow(): string {
	return window.moment().format('YYYY-MM-DD HH:mm');
}

/** Same 'YYYY-MM-DD' shape `buildAgentFrontmatter()` uses for `created`/`updated`. */
function todayNow(): string {
	return window.moment().format('YYYY-MM-DD');
}

function snapshotOf(
	frontmatter: Record<string, unknown>,
	body: string,
	regions: AgentSectionRegion[]
): ComparableSnapshot {
	const sections = {} as Record<AgentSectionId, AgentSectionRegion>;
	for (const region of regions) sections[region.id] = region;
	return buildComparableSnapshot(frontmatter, body, sections);
}

/**
 * Fábrica — all state below lives per-instance (never module-scoped), so
 * each recorder (and each test) starts from clean state.
 */
export function createChangelogRecorder(deps: ChangelogRecorderDeps): ChangelogRecorder {
	const { app, vaultStorage } = deps;
	const debounceMs = deps.debounceMs ?? CHANGELOG_DEBOUNCE_MS;

	const debouncers = new Map<string, Debouncer<[TFile], void>>();
	const snapshots = new Map<string, ComparableSnapshot>();
	const inFlight = new Set<string>();
	/** Paths currently showing a broken anchor contract — suppresses repeat Notices until a parse succeeds again (D-08). */
	const warned = new Set<string>();
	/** Same suppression for the external-target failures, keyed by the agent note's path; cleared after a successful external write. */
	const warnedExternal = new Set<string>();

	function settingsNow(): ChangelogSettingsView {
		return deps.getSettings?.() ?? { changelogTarget: 'note', changelogFolder: '' };
	}

	function warnExternalOnce(filePath: string, message: string): void {
		if (warnedExternal.has(filePath)) return;
		new Notice(message);
		warnedExternal.add(filePath);
	}

	function externalFolder(): string {
		return normalizePath(settingsNow().changelogFolder.trim());
	}

	/** The other existing note an external changelog already belongs to, by its link. */
	async function externalChangelogOwner(target: string, filePath: string): Promise<string | undefined> {
		const file = app.vault.getAbstractFileByPath(target);
		if (!(file instanceof TFile)) return undefined;
		const link = readProperty(readNote(await app.vault.read(file)).frontmatter, 'changelogOf');
		const linked = typeof link === 'string' ? /^\[\[([^|\]#]+)/.exec(link)?.[1]?.trim() : undefined;
		// A link without a folder does not say which of two notes it means.
		if (!linked?.includes('/')) return undefined;
		const notePath = `${linked.replace(/\.md$/, '')}.md`;
		return notePath !== filePath && app.vault.getAbstractFileByPath(notePath) ? notePath : undefined;
	}

	/**
	 * Writes one stamp into the external changelog. Returns true on a
	 * successful write (caller then advances the snapshot), false when nothing
	 * was written for a reason already surfaced as a Notice. Re-throws any
	 * other failure after the Notice — same propagation contract as the
	 * `'note'` branch, whose write rejection reaches `schedule()`'s catch.
	 */
	async function writeExternal(file: TFile, filePath: string, entryLine: string): Promise<boolean> {
		const folderSetting = settingsNow().changelogFolder.trim();
		if (!folderSetting) {
			warnExternalOnce(filePath, t('changelog.noFolder'));
			return false;
		}
		const folder = externalFolder();
		const target = externalChangelogPath(folder, file.basename);
		const sourcePathNoExt = filePath.replace(/\.md$/, '');
		const owner = await externalChangelogOwner(target, filePath);
		if (owner) {
			warnExternalOnce(filePath, t('changelog.taken', { target, note: owner }));
			return false;
		}
		try {
			await vaultStorage.upsertNote(
				target,
				() => buildExternalChangelogSkeleton({ basename: file.basename, sourcePathNoExt, today: todayNow() }),
				(content) => insertExternalChangelogEntry(content, entryLine)
			);
		} catch (error) {
			const reason = errorText(error);
			if (reason === NOT_INDEXED_ERROR) {
				warnExternalOnce(filePath, t('changelog.notIndexed', { target }));
				return false;
			}
			warnExternalOnce(filePath, t('changelog.failed', { target, error: reason }));
			throw error;
		}
		warnedExternal.delete(filePath);
		return true;
	}

	async function seed(file: TFile): Promise<void> {
		const filePath = file.path;
		if (snapshots.has(filePath)) return;
		const { frontmatter, body } = readNote(await app.vault.read(file));
		if (frontmatter.type !== 'agent') return;
		const parsed = parseAgentSections(body);
		// A settled edit may have set a newer baseline during the read.
		if (!parsed.ok || snapshots.has(filePath)) return;
		snapshots.set(filePath, snapshotOf(frontmatter, body, parsed.sections));
	}

	async function handleSettled(file: TFile): Promise<void> {
		// WR-03 precedent (runPrompt.ts): snapshot the path ONCE — Obsidian
		// mutates TFile.path in place on rename, so re-reading file.path later
		// in this function could silently operate on the wrong key.
		const filePath = file.path;

		// D-11 layer 1 (best-effort, widened 06-07/WR-02 to cover the WHOLE
		// function — read, parse, diff, AND write, not just the write): a
		// reentrant call for the same path already being processed is
		// discarded silently — no read, no Notice. Unlike runPrompt.ts's
		// inFlight guard (a user-triggered action, worth a Notice), this
		// reentrant event would originate from the plugin's own write, not
		// from the user. `inFlight.add()` happens here, BEFORE the first
		// `await`, so a second call arriving anywhere during this function's
		// execution — including while the first is still mid-read — is
		// discarded instead of independently reading/diffing the same stale
		// `prev` baseline and producing a duplicate entry. This remains
		// best-effort, not the real guarantee: Obsidian does not promise the
		// `modify` event from the plugin's own write arrives before that
		// write's Promise resolves and releases this guard — layer 2
		// (`diffSnapshots` returning `[]`) below is what actually terminates
		// the write loop regardless of this layer's timing, and must never be
		// removed under the belief that this layer alone is sufficient.
		if (inFlight.has(filePath)) {
			return;
		}
		inFlight.add(filePath);
		try {
			const { frontmatter, body } = readNote(await app.vault.read(file));

			// DL-03 (06-07 gap closure): authoritative `type: agent` check,
			// positioned BEFORE parseAgentSections() on purpose. A note reaching
			// here via main.ts's cache-miss forward may turn out to be
			// `type: prompt` (or have no frontmatter at all) once its real
			// frontmatter is read — such a note has no `pas:` anchors, and
			// parsing it for sections first would trip the D-08 broken-anchor
			// Notice for a note that was never an agent note in the first place.
			// No write, no Notice, no snapshot seed, no touch of `warned`.
			if (frontmatter.type !== 'agent') {
				return;
			}

			const parsed = parseAgentSections(body);
			if (!parsed.ok) {
				// D-08: never repair by inferring a boundary from heading text —
				// report the offending marker and leave the note untouched. No
				// write, no snapshot update, on any parse failure.
				if (!warned.has(filePath)) {
					new Notice(t('changelog.anchorsBroken', { marker: parsed.marker }));
					warned.add(filePath);
				}
				return;
			}
			warned.delete(filePath);

			const next = snapshotOf(frontmatter, body, parsed.sections);

			const prev = snapshots.get(filePath);
			if (!prev) {
				// No baseline: the note changed without ever being opened this
				// session (a sync, another plugin). What it looked like before is
				// unknown, so seed in silence instead of inventing an entry.
				// Notes the user opens already have a baseline from `seed()`.
				snapshots.set(filePath, next);
				return;
			}

			const changes = diffSnapshots(prev, next);
			if (changes.length === 0) {
				// D-11 layer 2 — the real convergence guarantee: nothing relevant
				// changed, so nothing is written, regardless of layer 1's timing.
				return;
			}

			const entryLine = formatChangelogEntry(timestampNow(), changes);

			if (settingsNow().changelogTarget === 'external') {
				// No write to the agent note at all — not the entry, not `updated`.
				// Snapshot advances only after the external write succeeded.
				const written = await writeExternal(file, filePath, entryLine);
				if (written) {
					snapshots.set(filePath, next);
				}
				return;
			}

			const today = todayNow();
			await vaultStorage.editBodyAndFrontMatter(
				file,
				(currentBody) => insertChangelogEntry(currentBody, entryLine),
				(fm) => {
					fm.updated = today;
				}
			);
			// Advance the baseline ONLY after a successful write — a rejected
			// write must never move the snapshot past what's actually on disk,
			// or the next settled observation would silently miss a change
			// that never made it into the note.
			snapshots.set(filePath, next);
		} finally {
			inFlight.delete(filePath);
		}
	}

	function schedule(file: TFile): void {
		// One debouncer per path is required: a single shared debouncer would
		// let editing Note A and then Note B within the same silence window
		// cancel Note A's pending check.
		let debouncer = debouncers.get(file.path);
		if (!debouncer) {
			debouncer = debounce(
				(scheduledFile: TFile) => {
					handleSettled(scheduledFile).catch((error) =>
						console.error('Prompt and Agent Studio: changelog recorder failed', error)
					);
				},
				debounceMs,
				true
			);
			debouncers.set(file.path, debouncer);
		}
		debouncer(file);
	}

	function flushPending(): void {
		// D-14: Debouncer.run() clears the timer and, if a call is pending,
		// invokes it immediately — exactly the flush onunload() needs.
		for (const debouncer of debouncers.values()) {
			debouncer.run();
		}
	}

	function forgetPath(path: string): void {
		debouncers.get(path)?.cancel();
		debouncers.delete(path);
		snapshots.delete(path);
		warned.delete(path);
		warnedExternal.delete(path);
	}

	/**
	 * 06-09 gap closure (CR-01) — the `rename` counterpart to `forgetPath()`
	 * above, which stays byte-identical and keeps serving `delete` (where
	 * discarding is correct). This function MIGRATES state instead of
	 * discarding it, in the DL-02 order below, and the order is not
	 * incidental: `handleSettled()`'s drained call captures `file.path`
	 * AFTER Obsidian has already mutated it to `newFile.path` (the rename
	 * already happened on the real Vault by the time this event fires), so
	 * it will look up `snapshots`/`warned` under the NEW key. Migrating
	 * those maps before draining means that lookup finds the migrated
	 * baseline instead of nothing — draining first (the shape sketched in
	 * 06-REVIEW.md) only worked by microtask-ordering accident, since the
	 * migration would still complete before `handleSettled()`'s first
	 * `await` returns; this order is correct independent of that accident.
	 * Drains via `debouncer.run()` — the exact same D-14 mechanism
	 * `flushPending()` already uses for `onunload()`, not a reimplementation
	 * — never the cancel-and-discard call `forgetPath()` uses on purpose.
	 */
	function renamePath(oldPath: string, newFile: TFile): void {
		const snapshot = snapshots.get(oldPath);
		if (snapshot) {
			snapshots.delete(oldPath);
			snapshots.set(newFile.path, snapshot);
		}

		if (warned.has(oldPath)) {
			warned.delete(oldPath);
			warned.add(newFile.path);
		}
		warnedExternal.delete(oldPath);

		// External target: the changelog is named after the note's basename, so a
		// rename would silently start a second changelog under the new name. It is
		// NOT renamed here (people and the Zelador own that note); the user is told.
		if (settingsNow().changelogTarget === 'external' && deps.getSettings) {
			const oldBase = (oldPath.split('/').pop() ?? '').replace(/\.md$/, '');
			if (oldBase && oldBase !== newFile.basename) {
				const folder = externalFolder();
				const oldTarget = externalChangelogPath(folder, oldBase);
				const newTarget = externalChangelogPath(folder, newFile.basename);
				if (app.vault.getAbstractFileByPath(oldTarget) && !app.vault.getAbstractFileByPath(newTarget)) {
					new Notice(t('changelog.renameToo', { oldTarget, newTarget }));
				}
			}
		}

		debouncers.get(oldPath)?.run();
		debouncers.delete(oldPath);
	}

	return { seed, schedule, handleSettled, flushPending, forgetPath, renamePath };
}
