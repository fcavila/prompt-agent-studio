import type { PluginSettings } from '../settings/settingsSchema';
import { TARGET_IDS } from '../targets/registry';
import { marksOf } from '../targets/targetState';
import { changeFile } from './changeFile';
import * as externalFiles from './claudeCodeSync';
import type { FileCopy, FileHistory } from './fileHistory';

export interface UndoPreview {
	/** What is on disk now; `null` when there is no file. */
	now: string | null;
	/** `nothing`: already as it was. `edited`: a file the sync created has changes of its own, so it is not deleted. */
	action: 'restore' | 'delete' | 'nothing' | 'edited';
	/** The file changed after this sync. */
	changedSince: boolean;
}

/** Throws when the file cannot be read. */
export function previewUndo(copy: FileCopy): UndoPreview {
	const now = externalFiles.readTargetFile(copy.path).content ?? null;
	const changedSince = (now === null ? null : externalFiles.hashContent(now)) !== copy.afterHash;
	if (now === copy.before) return { now, action: 'nothing', changedSince };
	if (copy.before !== null) return { now, action: 'restore', changedSince };
	return { now, action: changedSince ? 'edited' : 'delete', changedSince };
}

/** `false` when the file is no longer what `preview` showed. The state undone is copied too, so an undo can be undone. */
export async function undo(
	history: FileHistory,
	settings: PluginSettings,
	copy: FileCopy,
	preview: UndoPreview
): Promise<boolean> {
	const { path, note, folder, before, mark } = copy;
	const swapped = mark && { previous: mark.written, written: mark.previous };
	const done = await changeFile(history, { path, note, folder, before: preview.now, after: before, mark: swapped });
	if (!done) return false;
	if (mark && !preview.changedSince) setMark(settings, path, mark.written, mark.previous);
	return true;
}

function setMark(settings: PluginSettings, path: string, from: string, to: string): void {
	for (const id of TARGET_IDS) {
		for (const mark of Object.values(marksOf(settings, id))) {
			if (mark.targetPath === path && mark.hash === from) mark.hash = to;
		}
	}
	for (const files of Object.values(settings.instructionFiles ?? {})) {
		if (files[path] === from) files[path] = to;
	}
}
