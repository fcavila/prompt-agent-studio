import { errorText, t } from '../i18n';
import type { PluginSettings } from '../settings/settingsSchema';
import * as externalFiles from '../sync/claudeCodeSync';
import { getTarget } from './registry';
import { folderOf, marksOf } from './targetState';
import type { NoteSource, TargetId } from './types';

export type LocateProblem =
	| 'sync-folder-not-configured'
	| 'sync-folder-missing'
	| 'sync-folder-not-a-directory'
	| 'empty-slug'
	| 'target-outside-folder'
	| 'write-failed';

export type LocateResult =
	| { ok: true; folder: string; path: string }
	| { ok: false; reason: LocateProblem; message: string };

/** Resolves the file a note writes to, or why it cannot. Never throws, never creates anything. */
export function locateTargetFile(settings: PluginSettings, id: TargetId, baseName: string): LocateResult {
	const target = getTarget(id);
	const no = (reason: LocateProblem, message: string): LocateResult => ({ ok: false, reason, message });

	let check: ReturnType<typeof externalFiles.checkSyncFolder>;
	try {
		check = externalFiles.checkSyncFolder(folderOf(settings, id));
	} catch (error) {
		return no('write-failed', t('sync.checkFailed', { target: target.label, error: errorText(error) }));
	}
	const { folder } = check;
	if (!check.ok) {
		if (check.reason === 'not-configured') {
			return no('sync-folder-not-configured', t('sync.notConfigured', { target: target.label }));
		}
		return check.reason === 'missing'
			? no('sync-folder-missing', t('sync.folderMissing', { target: target.label, folder }))
			: no('sync-folder-not-a-directory', t('sync.notDirectory', { target: target.label, folder }));
	}

	const relativePath = target.fileFor(baseName);
	if (!relativePath) return no('empty-slug', t('sync.emptySlug'));
	const resolved = externalFiles.resolveTargetPath(folder, relativePath);
	if (!resolved.ok) return no('target-outside-folder', t('sync.outsideFolder', { folder }));
	return { ok: true, folder, path: resolved.path };
}

/** `synced`: same content. `vault-changed`: only the note moved on. `disk-changed`: the file was edited or was never ours. */
export type FileState = 'synced' | 'missing' | 'vault-changed' | 'disk-changed';

export interface FileComparison {
	state: FileState;
	/** What the plugin would write. */
	next: string;
	/** What is on disk; undefined when there is no file. */
	current?: string;
	mtimeMs?: number;
}

/** Throws when the file exists but cannot be read. */
export function compareWithDisk(
	settings: PluginSettings,
	id: TargetId,
	notePath: string,
	path: string,
	source: NoteSource
): FileComparison {
	const target = getTarget(id);
	const file = externalFiles.readTargetFile(path);
	if (!file.exists) return { state: 'missing', next: target.render(source) };
	const current = file.content ?? '';
	const mtimeMs = file.mtimeMs ?? 0;
	const next = target.render(source, current);
	const mark = externalFiles.getUsableMark(marksOf(settings, id), notePath, path);
	const state = isSameContent()
		? 'synced'
		: externalFiles.hasDiverged(mark, current)
			? 'disk-changed'
			: 'vault-changed';
	return { state, next, current, mtimeMs };

	function isSameContent(): boolean {
		if (current === next) return true;
		try {
			return target.normalize(current) === next;
		} catch {
			return false;
		}
	}
}
