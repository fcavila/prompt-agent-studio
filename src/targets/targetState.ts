/** Where each target's folder and sync marks live. Claude Code keeps the two fields it had before other targets existed. */

import type { ClaudeCodeSyncMark, PluginSettings } from '../settings/settingsSchema';
import { existingHomeFolder } from '../sync/claudeCodeSync';
import { TARGET_IDS, getTarget } from './registry';
import type { TargetId } from './types';

export function folderOf(settings: PluginSettings, id: TargetId): string {
	return (id === 'claude-code' ? settings.claudeCodeSyncFolder : settings.targetFolders?.[id]) ?? '';
}

/** The folder the tool uses by default, when it exists here and none was chosen yet. */
export function suggestFolder(settings: PluginSettings, id: TargetId): string | undefined {
	const { homeFolder } = getTarget(id);
	return folderOf(settings, id) || !homeFolder ? undefined : existingHomeFolder(homeFolder);
}

export function setFolder(settings: PluginSettings, id: TargetId, folder: string): void {
	if (id === 'claude-code') settings.claudeCodeSyncFolder = folder;
	else settings.targetFolders = { ...settings.targetFolders, [id]: folder };
}

/** The live record: writing to it changes the settings. */
export function marksOf(settings: PluginSettings, id: TargetId): Record<string, ClaudeCodeSyncMark> {
	if (id === 'claude-code') return settings.claudeCodeSyncMarks;
	settings.targetMarks ??= {};
	return (settings.targetMarks[id] ??= {});
}

/** Moves everything recorded under a renamed note's path. Returns false when there was nothing to move. */
export function moveNoteState(settings: PluginSettings, oldPath: string, newPath: string): boolean {
	const records: Record<string, unknown>[] = [
		...TARGET_IDS.map((id) => marksOf(settings, id)),
		(settings.instructionFiles ??= {}),
	];
	let moved = false;
	for (const record of records) {
		if (record[oldPath] === undefined) continue;
		record[newPath] = record[oldPath];
		delete record[oldPath];
		moved = true;
	}
	return moved;
}
