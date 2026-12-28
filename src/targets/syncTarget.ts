/**
 * Writes one note to one target. No Modal import: confirmations are injected,
 * so every path is testable. Each refusal has a name, shows exactly one
 * Notice, and leaves the disk untouched.
 *
 * The checks run in a fixed order, and the user is only asked to confirm once
 * all of them passed: a note that was going to be refused never opens a dialog.
 */

import { Notice, Platform } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { errorText, t } from '../i18n';
import { findSecret } from '../quality/secrets';
import type { ClaudeCodeSyncMark, PluginSettings } from '../settings/settingsSchema';
import { propertyName } from '../storage/properties';
import { readNote } from '../storage/readNote';
import * as externalFiles from '../sync/claudeCodeSync';
import { compareWithDisk, locateTargetFile } from './locate';
import type { FileComparison, LocateProblem } from './locate';
import { findOwner } from './owner';
import { noteKind, toNoteSource } from './noteSource';
import type { NoteSourceProblem } from './noteSource';
import { destinationsOf, getTarget } from './registry';
import { marksOf } from './targetState';
import type { TargetId } from './types';

export interface SyncTargetDeps {
	app: App;
	file: TFile;
	targetId: TargetId;
	settings: PluginSettings;
	saveSettings: () => Promise<void>;
	/** Only asked when the file on disk is not what the plugin last wrote. */
	confirmOverwrite: (path: string, change: { current: string; next: string }) => Promise<boolean>;
	/** Only asked when the file of the note's previous name is still exactly as the plugin left it. */
	confirmRemoveOld: (oldPath: string) => Promise<boolean>;
	/** Asked when the text seems to contain a key: the file leaves the vault. */
	confirmSecret: (path: string, sample: string) => Promise<boolean>;
}

export type SyncTargetResult =
	| { ok: true; path: string }
	| {
			ok: false;
			reason:
				| 'not-agent'
				| 'wrong-platform'
				| 'desktop-only'
				| LocateProblem
				| NoteSourceProblem
				| 'no-description'
				| 'too-long'
				| 'taken'
				| 'cancelled';
			message: string;
	  };

type RefusalReason = Extract<SyncTargetResult, { ok: false }>['reason'];

function refuse(reason: RefusalReason, message: string): SyncTargetResult {
	new Notice(`Prompt and Agent Studio: ${message}`);
	return { ok: false, reason, message };
}

export async function syncNoteToTarget(deps: SyncTargetDeps): Promise<SyncTargetResult> {
	const { app, file, targetId, settings } = deps;
	const target = getTarget(targetId);
	const notePath = file.path;

	// The cache is a fast path. When it does not know the file yet, the note itself decides.
	const cache = app.metadataCache.getFileCache(file);
	if (cache !== null && noteKind(cache.frontmatter?.type) !== target.kind) {
		return refuse('not-agent', t('sync.notSyncable'));
	}
	const { frontmatter, body } = readNote(await app.vault.read(file));
	const kind = noteKind(frontmatter.type);
	if (kind !== target.kind) return refuse('not-agent', t('sync.notSyncable'));

	if (!destinationsOf(kind, frontmatter).includes(targetId)) {
		return refuse('wrong-platform', noDestinationMessage(frontmatter));
	}
	if (!Platform.isDesktopApp) return refuse('desktop-only', t('sync.desktopOnly'));

	const located = locateTargetFile(settings, targetId, file.basename);
	if (!located.ok) return refuse(located.reason, located.message);
	const { path } = located;
	const owner = findOwner(app, settings, targetId, notePath, file.basename, path);
	if (owner) return refuse('taken', t('sync.taken', { path, note: owner }));

	const read = toNoteSource(kind, file.basename, frontmatter, body);
	if (!read.ok) return refuse(read.reason, read.message);
	const { source } = read;
	if (target.needsDescription && !source.description) {
		return refuse('no-description', t('sync.noDescription', { target: target.label, property: propertyName('description') }));
	}
	if (target.maxInstructions !== undefined && source.instructions.length > target.maxInstructions) {
		return refuse('too-long', t('sync.tooLong', { target: target.label, max: target.maxInstructions }));
	}

	const compare = () => compareWithDisk(settings, targetId, notePath, path, source);
	let comparison: FileComparison;
	try {
		const secret = findSecret(compare().next);
		if (secret && !(await deps.confirmSecret(path, secret))) return refuse('cancelled', t('sync.cancelled', { path }));

		// The file is read again after every dialog, and only content the user has seen is replaced.
		// From the last read to the write below nothing is awaited.
		comparison = compare();
		while (comparison.state === 'disk-changed') {
			const { current = '', next } = comparison;
			if (!(await deps.confirmOverwrite(path, { current, next }))) {
				return refuse('cancelled', t('sync.cancelled', { path }));
			}
			comparison = compare();
			if (comparison.current === current) break;
		}
	} catch (error) {
		return refuse('write-failed', t('sync.readFailed', { path, error: errorText(error) }));
	}
	const { state, current, next } = comparison;

	let mtimeMs = comparison.mtimeMs ?? 0;
	// Same content, maybe formatted by hand: rewriting it would only create noise.
	const written = state === 'synced' && current !== undefined ? current : next;
	try {
		if (state === 'missing') externalFiles.ensureItemFolder(located.folder, path);
		if (state !== 'synced') mtimeMs = externalFiles.writeTargetFileAtomically(path, next);
	} catch (error) {
		return refuse('write-failed', t('sync.writeFailed', { path, error: errorText(error) }));
	}

	const marks = marksOf(settings, targetId);
	const previous = marks[notePath];
	marks[notePath] = {
		hash: externalFiles.hashContent(written),
		mtimeMs,
		targetPath: path,
		syncedAt: window.moment().format('YYYY-MM-DD HH:mm'),
	};
	await deps.saveSettings();

	const property = propertyName('description');
	new Notice(`Prompt and Agent Studio: ${t(source.description ? 'sync.done' : 'sync.doneNoDescription', { path, property })}`);
	await retirePreviousFile(deps, notePath, previous, path, located.folder);
	return { ok: true, path };
}

/** Why a note has nowhere to be written. */
export function noDestinationMessage(frontmatter: Record<string, unknown>): string {
	const { platform } = frontmatter;
	if (frontmatter.type === 'agent' && typeof platform === 'string' && platform) {
		return t('sync.wrongPlatform', { platform });
	}
	return t('sync.noDestination');
}

/**
 * After a rename the note syncs to a new file, and the tool would load the old
 * one as a second item. Deletes it only with the user's consent and only if
 * its content is still what the plugin wrote. A file outside the current
 * folder means the configured folder changed, not the note's name, so it is
 * left alone.
 */
async function retirePreviousFile(
	{ settings, targetId, confirmRemoveOld }: SyncTargetDeps,
	notePath: string,
	previous: ClaudeCodeSyncMark | undefined,
	path: string,
	folder: string
): Promise<void> {
	if (!previous || externalFiles.isSamePath(previous.targetPath, path)) return;
	const oldPath = previous.targetPath;
	const oldRelative = externalFiles.relativeTo(folder, oldPath);
	if (oldRelative === null || getTarget(targetId).baseNameOf(oldRelative) === null) return;
	const ownedByAnotherNote = Object.entries(marksOf(settings, targetId)).some(
		([otherPath, mark]) => otherPath !== notePath && mark.targetPath === oldPath
	);
	if (ownedByAnotherNote) return;

	try {
		const isUntouched = () => {
			const old = externalFiles.readTargetFile(oldPath);
			return old.exists ? externalFiles.hashContent(old.content ?? '') === previous.hash : undefined;
		};
		const untouched = isUntouched();
		if (untouched === undefined) return;
		// Checked again after the dialog: the file may change while it is open.
		if (untouched && (await confirmRemoveOld(oldPath)) && isUntouched()) {
			externalFiles.removeTargetFile(oldPath, folder);
			new Notice(`Prompt and Agent Studio: ${t('sync.oldRemoved', { path: oldPath })}`);
			return;
		}
	} catch (error) {
		console.error('Prompt and Agent Studio: could not remove the previous file', error);
	}
	new Notice(`Prompt and Agent Studio: ${t('sync.oldKept', { path: oldPath })}`);
}
